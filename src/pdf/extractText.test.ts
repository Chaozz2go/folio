// @ts-expect-error type error without @types/node package
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractText } from "./extractText";

const load = (name: string): ArrayBuffer => {
  const buf: Uint8Array = readFileSync(`src/pdf/fixtures/${name}`);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
};

describe("extractText", () => {
  it("returns one string per page", async () => {
    const pages = await extractText(load("two-pages.pdf"));
    expect(pages).toHaveLength(2);
    expect(pages[0]).toContain("Hallo Seite eins");
    expect(pages[1]).toContain("Seite zwei Text");
  });

  it("returns an empty string for an image-only page", async () => {
    expect(await extractText(load("scanned.pdf"))).toEqual([""]);
  });

  it("rejects garbage", async () => {
    await expect(extractText(new TextEncoder().encode("kein pdf").buffer)).rejects.toThrow();
  });
});
