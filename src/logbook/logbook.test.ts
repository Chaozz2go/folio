import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { createExtensions } from "../editor/extensions";
import { parseMarkdown, serializeEditor } from "../editor/markdown";
import { parseEntry } from "../incident/incident";
import { TimelineView, findTimeline } from "../incident/TimelineView";
import { insertLogEntries, logAdditions, logLine } from "./logbook";

const d = new Date(2026, 11, 4, 13, 10);

describe("server logbook", () => {
  it("writes an entry with the year, the name and the kind", () => {
    expect(logLine("Chris", "Updates eingespielt", d, "wartung")).toBe("**04.12.2026 13:10** Chris · Wartung: Updates eingespielt");
    expect(logLine("Chris", "Neustart\n- A\n- B", d, null)).toBe("**04.12.2026 13:10** Chris: Neustart\n\n  - A\n  - B");
    const e = parseEntry("04.12.2026 13:10 Chris · Störung: Platte voll")!;
    expect([e.time, e.user, e.kind, e.text]).toEqual(["04.12.2026 13:10", "Chris", "stoerung", "Platte voll"]);
  });

  it("puts the newest entry at the top of the page's logbook and draws it as a timeline", () => {
    const editor = new Editor({
      extensions: [...createExtensions({ resolveImage: (s) => s }), TimelineView],
      content: "# DC01\n\n## Logbuch\n\n- **01.12.2026 09:00** Anna · Wartung: alt\n\n## Zugang\n\nRDP\n",
      contentType: "markdown",
    });
    try {
      expect(insertLogEntries(editor, [logLine("Chris", "neu", d, "aenderung")])).toBe(true);
      const md = serializeEditor(editor);
      expect(md).toContain(
        "## Logbuch\n\n- **04.12.2026 13:10** Chris · Änderung: neu\n- **01.12.2026 09:00** Anna · Wartung: alt\n\n## Zugang",
      );
      const tl = findTimeline(editor.state.doc)!;
      expect(tl.entries.map((e) => e.entry.kind)).toEqual(["aenderung", "wartung"]);
      expect(editor.view.dom.querySelector(".tl-aenderung")).not.toBeNull();
      // No "important"/"hide from the report" buttons: a logbook has no report.
      expect(editor.view.dom.querySelector(".tl-actions")).toBeNull();
    } finally {
      editor.destroy();
    }
  });

  it("a server called Logbuch keeps its title: the entries go under its section", () => {
    const editor = new Editor({
      extensions: createExtensions({ resolveImage: (s) => s }),
      content: "# Logbuch\n\nDer Server heißt so.\n\n## Logbuch\n\n- **1** a\n",
      contentType: "markdown",
    });
    try {
      insertLogEntries(editor, [logLine("Chris", "neu", d, null)]);
      expect(serializeEditor(editor)).toContain(
        "# Logbuch\n\nDer Server heißt so.\n\n## Logbuch\n\n- **04.12.2026 13:10** Chris: neu\n- **1** a",
      );
    } finally {
      editor.destroy();
    }
  });

  it("an empty page gets its logbook", () => {
    const editor = new Editor({ extensions: createExtensions({ resolveImage: (s) => s }), content: "# FS01\n", contentType: "markdown" });
    try {
      insertLogEntries(editor, [logLine("Chris", "erster Eintrag", d, "notiz")]);
      expect(serializeEditor(editor)).toContain("# FS01\n\n## Logbuch\n\n- **04.12.2026 13:10** Chris · Notiz: erster Eintrag");
    } finally {
      editor.destroy();
    }
  });

  it("takes over entries someone else put at the top while the page was open", () => {
    const base = "# DC01\n\n## Logbuch\n\n- **1** a\n";
    const theirs = "# DC01\n\n## Logbuch\n\n- **2** b\n\n  - x\n- **1** a\n";
    expect(logAdditions(base, theirs)).toEqual(["**2** b\n\n  - x"]);
    expect(logAdditions(base, base.replace("a", "geändert"))).toBeNull();
    // parsed back: one entry with its list
    const doc = parseMarkdown(`## Logbuch\n\n- **2** b\n\n  - x\n`) as { content: { type: string; content?: unknown[] }[] };
    expect(doc.content.find((n) => n.type === "bulletList")!.content).toHaveLength(1);
  });
});
