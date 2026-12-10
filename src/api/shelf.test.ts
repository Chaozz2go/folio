// @vitest-environment node
import { describe, it, expect, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue({ id: "B/01 A/01 x.md" }),
  convertFileSrc: (p: string) => `asset://${p}`,
}));

import { invoke } from "@tauri-apps/api/core";
import { completeTask, createPage, importPdfBytes, pageAbsPath, bookAbsPath, saveImage, search } from "./shelf";

describe("shelf api", () => {
  it("completeTask hands a recurring task's next turn along", async () => {
    await completeTask({ area: "privat", pageId: "B/01 K/01 S.md", line: 2, text: "Logs prüfen wöchentlich bis 07.12.2099" });
    expect(invoke).toHaveBeenCalledWith("complete_task", {
      area: "privat",
      pageId: "B/01 K/01 S.md",
      line: 2,
      text: "Logs prüfen wöchentlich bis 07.12.2099",
      next: "Logs prüfen wöchentlich bis 14.12.2099",
    });
    await completeTask({ area: "privat", pageId: "B/01 K/01 S.md", line: 2, text: "Einmalig" });
    expect(invoke).toHaveBeenLastCalledWith("complete_task", expect.objectContaining({ next: null }));
  });

  it("createPage invokes create_page with camelCase args", async () => {
    await createPage("B/01 A", "x", null, "");
    expect(invoke).toHaveBeenCalledWith("create_page", {
      chapterId: "B/01 A",
      title: "x",
      after: null,
      content: "",
    });
  });

  it("saveImage sends the bytes as raw body with encoded headers", async () => {
    const bytes = new Uint8Array([1, 2]);
    await saveImage("Mein Buch (2)", "Bild ä.png", bytes);
    expect(invoke).toHaveBeenCalledWith("save_image", bytes, {
      headers: {
        "x-book-id": "Mein%20Buch%20(2)",
        "x-file-name": "Bild%20%C3%A4.png",
      },
    });
  });

  it("importPdfBytes sends the bytes as raw body with encoded headers", async () => {
    const bytes = new Uint8Array([3]);
    await importPdfBytes("B/01 Kapitel", "Skript v2.pdf", bytes);
    expect(invoke).toHaveBeenCalledWith("import_pdf_bytes", bytes, {
      headers: { "x-chapter-id": "B%2F01%20Kapitel", "x-file-name": "Skript%20v2.pdf" },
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
