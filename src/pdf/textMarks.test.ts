import { describe, expect, it } from "vitest";
import { clearMarks, markTerms } from "./textMarks";

function layer(...lines: string[]) {
  const box = document.createElement("div");
  for (const l of lines) {
    const s = document.createElement("span");
    s.textContent = l;
    box.append(s);
  }
  return box;
}

describe("markTerms", () => {
  it("wraps the search words in the text layer, case-insensitive, whole words only for short ones", () => {
    const box = layer("Rechtlich ist jedes Tattoo", "eine Körperverletzung. Sieben sie");
    const marks = markTerms(box, ["tattoo", "sie"]);
    expect(marks.map((m) => m.textContent)).toEqual(["Tattoo", "sie"]);
    expect(marks.every((m) => m.className === "pdf-mark highlight appended")).toBe(true);
    // the visible text stays the same
    expect(box.textContent).toBe("Rechtlich ist jedes Tattooeine Körperverletzung. Sieben sie");
  });

  it("marks longer words also inside a word, and clearMarks restores the spans", () => {
    const box = layer("Tattoostudio und Tattoo");
    expect(markTerms(box, ["tattoo"])).toHaveLength(2);
    clearMarks(box);
    expect(box.querySelectorAll(".pdf-mark")).toHaveLength(0);
    expect(box.firstElementChild!.childNodes).toHaveLength(1);
    expect(box.textContent).toBe("Tattoostudio und Tattoo");
  });

  it("marks only the typed sentence when the page has it, also across lines", () => {
    const box = layer("Das ist keine Kunst, eine", "Einwilligung: Rechtlich ist jedes Tattoo eine", "Körperverletzung, die nur");
    const marks = markTerms(box, ["jedes", "tattoo", "eine", "körperverletzung"]);
    expect(marks.map((m) => m.textContent)).toEqual(["jedes Tattoo eine", "Körperverletzung"]);
  });

  it("marks nothing for no words", () => {
    expect(markTerms(layer("Hallo"), [])).toEqual([]);
  });
});
