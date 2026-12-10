import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { createExtensions } from "../editor/extensions";
import { parseMarkdown, serializeEditor } from "../editor/markdown";
import { HIDDEN, IMPORTANT } from "./incident";
import { TimelineView, findTimeline, toggleEntryFlag } from "./TimelineView";

const MD =
  "# T\n\n## Zeitlinie\n\n- **01.12. 14:02** Tom · Entscheidung: eröffnet\n- **01.12. 14:06** Anna: Kaffee\n\n## Maßnahmen\n\n- nicht die Zeitlinie\n";

describe("TimelineView", () => {
  let editor: Editor;
  afterEach(() => editor.destroy());
  const make = () => {
    editor = new Editor({ extensions: [...createExtensions({ resolveImage: (s) => s }), TimelineView], content: parseMarkdown(MD) });
    return editor;
  };

  it("draws the timeline list with a class per kind", () => {
    const e = make();
    const list = e.view.dom.querySelector("ul.incident-timeline")!;
    expect(list).not.toBeNull();
    const items = list.querySelectorAll("li.tl-item");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveClass("tl-entscheidung");
    expect(items[1]).toHaveClass("tl-note");
    expect(items[0].querySelector(".tl-tags")!.textContent).toBe(" · Entscheidung");
    // the other list stays plain
    expect(e.view.dom.querySelectorAll("li.tl-item")).toHaveLength(2);
  });

  it("marks entries important or hidden in the Markdown", () => {
    const e = make();
    const [, second] = findTimeline(e.state.doc)!.entries;
    toggleEntryFlag(e.view, second.itemPos, IMPORTANT);
    expect(serializeEditor(e)).toContain("- **01.12. 14:06** Anna · wichtig: Kaffee\n");
    const again = findTimeline(e.state.doc)!.entries[1];
    toggleEntryFlag(e.view, again.itemPos, HIDDEN);
    expect(serializeEditor(e)).toContain("- **01.12. 14:06** Anna · wichtig · ausgeblendet: Kaffee\n");
    expect(e.view.dom.querySelectorAll("li.tl-hidden.tl-important")).toHaveLength(1);
    // the buttons do the same
    const star = e.view.dom.querySelectorAll<HTMLButtonElement>(".tl-actions .tl-btn")[0];
    star.click();
    expect(serializeEditor(e)).toContain("- **01.12. 14:02** Tom · Entscheidung · wichtig: eröffnet\n");
  });
});
