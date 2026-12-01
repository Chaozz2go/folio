import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { FindReplace, findKey, findMatches } from "./FindReplace";

let editor: Editor | null = null;
afterEach(() => editor?.destroy());

function make(html: string) {
  editor = new Editor({ extensions: [StarterKit, FindReplace], content: html });
  return editor;
}

describe("find and replace", () => {
  it("finds every match, ignoring case unless asked", () => {
    const e = make("<p>Apfel und apfel</p><h2>Ein APFEL</h2>");
    expect(findMatches(e.state.doc, "apfel")).toHaveLength(3);
    expect(findMatches(e.state.doc, "apfel", true)).toHaveLength(1);
    expect(findMatches(e.state.doc, "")).toHaveLength(0);
  });

  it("finds text across marks", () => {
    const e = make("<p>Ap<strong>fel</strong>baum</p>");
    const [m] = findMatches(e.state.doc, "apfel");
    expect(e.state.doc.textBetween(m.from, m.to)).toBe("Apfel");
  });

  it("steps through the matches and wraps around", () => {
    const e = make("<p>a b a b a</p>");
    e.commands.setFindQuery("a");
    const cur = () => findKey.getState(e.state)!.current;
    expect(findKey.getState(e.state)!.matches).toHaveLength(3);
    const first = cur();
    e.commands.findNext();
    e.commands.findNext();
    e.commands.findNext();
    expect(cur()).toBe(first);
    e.commands.findPrevious();
    expect(cur()).toBe((first + 2) % 3);
  });

  it("replaces one match or all of them", () => {
    const e = make("<p>Katze, Katze, Katze</p>");
    e.commands.setFindQuery("Katze");
    e.commands.replaceCurrent("Hund");
    expect(e.getText()).toMatch(/Hund/);
    expect(findKey.getState(e.state)!.matches).toHaveLength(2);
    e.commands.replaceAll("Maus");
    expect(e.getText()).not.toContain("Katze");
    expect(e.getText().match(/Maus/g)).toHaveLength(2);
  });

  it("marks the matches", () => {
    const e = make("<p>eins zwei eins</p>");
    e.commands.setFindQuery("eins");
    expect(e.view.dom.querySelectorAll(".find-match")).toHaveLength(2);
    expect(e.view.dom.querySelectorAll(".find-match.current")).toHaveLength(1);
    e.commands.setFindQuery("");
    expect(e.view.dom.querySelectorAll(".find-match")).toHaveLength(0);
  });
});
