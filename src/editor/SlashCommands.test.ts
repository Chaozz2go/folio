import { describe, expect, it, vi } from "vitest";
import { filterSlashItems, slashItems } from "./SlashCommands";

const all = slashItems({ insertImage: vi.fn(), insertFile: vi.fn(), insertReference: vi.fn() });
const labels = (q: string) => filterSlashItems(all, q).map((i) => i.label);

describe("slash menu entries", () => {
  it("offers everything without a filter", () => {
    expect(labels("")).toEqual(all.map((i) => i.label));
    expect(labels("")).toContain("Warnung");
    expect(labels("")).toContain("Diagramm");
  });

  it("finds entries by name and by other words, best matches first", () => {
    expect(labels("über")[0]).toBe("Überschrift 1");
    expect(labels("h2")).toEqual(["Überschrift 2"]);
    expect(labels("todo")).toEqual(["Aufgabenliste"]);
    expect(labels("box")).toEqual(["Hinweis", "Tipp", "Wichtig", "Warnung", "Achtung"]);
    expect(labels("uber")[0]).toBe("Überschrift 1"); // without the umlaut
  });

  it("offers a code block in a language from two letters on", () => {
    expect(labels("pyt")).toContain("Codeblock: Python");
    expect(labels("p")).not.toContain("Codeblock: Python");
    expect(labels("sql")).toContain("Codeblock: SQL");
  });

  it("says nothing for unknown words", () => {
    expect(labels("xyzzy")).toEqual([]);
  });
});
