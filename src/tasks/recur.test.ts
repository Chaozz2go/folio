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

  it("takes the rhythm only at the end, not from a sentence", () => {
    expect(renewed("Prüfen, warum das Backup täglich fehlschlägt bis 10.12.2026", today)).toBeNull();
    expect(renewed("Bericht für jeden Tag der Woche", today)).toBeNull();
    expect(renewed("Logs prüfen täglich — Anna bis 10.12.2026", today)).toBe("Logs prüfen täglich — Anna bis 11.12.2026");
    expect(renewed("Logs prüfen bis 10.12.2026 täglich", today)).toBe("Logs prüfen bis 11.12.2026 täglich");
  });

  it("reads the due date like the task list does", () => {
    expect(renewed("am 01.02.2026 besprochen, monatlich bis 05.12.2026", today)).toBe("am 01.02.2026 besprochen, monatlich bis 05.01.2027");
    expect(renewed("Update monatlich bis 10.12.", today)).toBe("Update monatlich bis 10.01.2027");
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

  it("leaves a page alone that was reloaded from disk or is only read", () => {
    const make = () =>
      new Editor({
        extensions: createExtensions({ resolveImage: (s) => s }),
        content: "- [ ] Band wechseln wöchentlich bis 07.12.2099\n",
        contentType: "markdown",
      });
    const first = (e: Editor) => {
      let pos = -1;
      e.state.doc.descendants((n, p) => {
        if (pos < 0 && n.type.name === "taskItem") pos = p;
      });
      return pos;
    };
    const reloaded = make();
    const ro = make();
    try {
      // Someone else ticked it off; the page comes in again (not typed here).
      reloaded.view.dispatch(reloaded.state.tr.setNodeMarkup(first(reloaded), undefined, { checked: true }).setMeta("addToHistory", false));
      expect(serializeEditor(reloaded)).not.toContain("14.12.2099");
      ro.setEditable(false);
      ro.view.dispatch(ro.state.tr.setNodeMarkup(first(ro), undefined, { checked: true }));
      expect(serializeEditor(ro)).not.toContain("14.12.2099");
    } finally {
      reloaded.destroy();
      ro.destroy();
    }
  });
});
