import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { createExtensions } from "../editor/extensions";
import { serializeEditor } from "../editor/markdown";
import { renewed } from "./recur";

// Thursday, 3 December 2026
const today = new Date(2026, 11, 3);

describe("recurring tasks", () => {
  it("leaves tasks without a rhythm alone", () => {
    expect(renewed("Router tauschen bis 15.12.2026", today)).toBeNull();
  });

  it("moves the date on by the rhythm", () => {
    expect(renewed("Backup-Band wechseln jeden Montag bis 07.12.2026", today)).toBe("Backup-Band wechseln jeden Montag bis 14.12.2026");
    expect(renewed("Logs prüfen täglich bis 03.12.2026", today)).toBe("Logs prüfen täglich bis 04.12.2026");
    expect(renewed("Patchday wöchentlich bis 08.12.2026", today)).toBe("Patchday wöchentlich bis 15.12.2026");
    expect(renewed("Zertifikate monatlich bis 31.01.2027", today)).toBe("Zertifikate monatlich bis 28.02.2027");
    expect(renewed("Lizenzen jährlich bis 01.03.2027", today)).toBe("Lizenzen jährlich bis 01.03.2028");
    expect(renewed("Server neu starten alle 2 Wochen bis 10.12.2026", today)).toBe("Server neu starten alle 2 Wochen bis 24.12.2026");
    expect(renewed("Toner alle 3 Monate bis 15.12.2026", today)).toBe("Toner alle 3 Monate bis 15.03.2027");
  });

  it("never lands in the past: a late task comes back on the next date after today", () => {
    expect(renewed("Backup-Band wechseln jeden Montag bis 02.11.2026", today)).toBe("Backup-Band wechseln jeden Montag bis 07.12.2026");
    expect(renewed("Logs prüfen täglich bis 01.12.2026", today)).toBe("Logs prüfen täglich bis 04.12.2026");
  });

  it("gives a task without a date the next one", () => {
    expect(renewed("Backup-Band wechseln jeden Montag", today)).toBe("Backup-Band wechseln jeden Montag bis 07.12.2026");
    expect(renewed("Kaffee kaufen jeden Donnerstag @Chris", today)).toBe("Kaffee kaufen jeden Donnerstag @Chris bis 10.12.2026");
  });

  it("comes back on its own when ticked off in the editor", () => {
    const editor = new Editor({
      extensions: createExtensions({ resolveImage: (s) => s }),
      content: "- [ ] Backup-Band wechseln wöchentlich bis 07.12.2099\n- [ ] Einmalig\n",
      contentType: "markdown",
    });
    try {
      let pos = -1;
      editor.state.doc.descendants((n, p) => {
        if (pos < 0 && n.type.name === "taskItem") pos = p;
      });
      editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { checked: true }));
      expect(serializeEditor(editor)).toContain(
        "- [x] Backup-Band wechseln wöchentlich bis 07.12.2099\n- [ ] Backup-Band wechseln wöchentlich bis 14.12.2099\n- [ ] Einmalig",
      );
      // Ticking it off again does not add a second one.
      editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { checked: false }));
      editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { checked: true }));
      expect(serializeEditor(editor).match(/14\.12\.2099/g)).toHaveLength(1);
    } finally {
      editor.destroy();
    }
  });
});
