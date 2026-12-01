import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { createExtensions } from "../editor/extensions";
import { parseMarkdown, serializeEditor } from "../editor/markdown";
import {
  insertTimelineEntries,
  readFields,
  showStamp,
  timelineAdditions,
  timelineLine,
  withFieldTable,
  writeField,
} from "./incident";

const FM = "---\nnummer: INC-2026-0001\nstatus: offen\nende: \n---\n";

describe("incident fields", () => {
  it("reads and writes front matter fields, keeping the rest", () => {
    expect(readFields(FM)).toEqual({ nummer: "INC-2026-0001", status: "offen", ende: "" });
    const fm = writeField(writeField(FM, "status", "gelöst"), "verantwortlich", "Anna\nB");
    expect(fm).toBe("---\nnummer: INC-2026-0001\nstatus: gelöst\nende: \nverantwortlich: Anna B\n---\n");
    expect(writeField("", "status", "offen")).toBe("---\nstatus: offen\n---\n");
    expect(writeField("---\n---\n", "a", "b")).toBe("---\na: b\n---\n");
  });

  it("formats times like the backend", () => {
    expect(timelineLine("Anna", " Server neu\ngestartet ", new Date(2026, 11, 1, 9, 5))).toBe(
      "**01.12. 09:05** Anna: Server neu gestartet",
    );
    expect(showStamp("2026-12-01 14:02")).toBe("01.12.2026 14:02");
    expect(showStamp("irgendwas")).toBe("irgendwas");
  });

  it("puts the fields as a table below the heading for the export", () => {
    const out = withFieldTable(FM, "# INC-2026-0001 Mail\n\nText\n");
    expect(out).toMatch(/^# INC-2026-0001 Mail\n\n\| Status \|/);
    expect(out).toContain("| offen | – | – | – | – | – |");
    expect(withFieldTable("", "# Normal\n")).toBe("# Normal\n");
  });
});

describe("timeline additions from someone else", () => {
  const base = "---\nnummer: X\n---\n# T\n\n## Zeitlinie\n\n- **1** a\n\n## Ursache\n\nx\n";
  it("recognizes new entries at the end of the timeline", () => {
    const theirs = base.replace("- **1** a\n", "- **1** a\n- **2** b\n- **3** c\n");
    expect(timelineAdditions(base, theirs)).toEqual(["**2** b", "**3** c"]);
  });

  it("refuses anything else", () => {
    expect(timelineAdditions(base, base)).toBeNull();
    expect(timelineAdditions(base, base.replace("x\n", "y\n"))).toBeNull();
    expect(timelineAdditions(base, base.replace("x\n", "x\n- neu\n"))).toBeNull();
    expect(timelineAdditions(base, base.replace("- **1** a\n", "- **1** a\nkein Punkt\n"))).toBeNull();
  });
});

describe("inserting timeline entries in the editor", () => {
  let editor: Editor | null = null;
  afterEach(() => editor?.destroy());
  const make = (md: string) => {
    editor = new Editor({ extensions: createExtensions({ resolveImage: (s) => s }), content: parseMarkdown(md) });
    return editor;
  };

  it("adds them at the end of the timeline list", () => {
    const e = make("# T\n\n## Zeitlinie\n\n- **1** a\n\n## Ursache\n\nx\n");
    insertTimelineEntries(e, ["**2** b"]);
    expect(serializeEditor(e)).toBe("# T\n\n## Zeitlinie\n\n- **1** a\n- **2** b\n\n## Ursache\n\nx\n");
  });

  it("starts a list or the whole section when missing", () => {
    const e = make("# T\n\n## Zeitlinie\n\n## Ursache\n");
    insertTimelineEntries(e, ["b"]);
    expect(serializeEditor(e)).toBe("# T\n\n## Zeitlinie\n\n- b\n\n## Ursache\n");
    const f = make("# T\n");
    editor = f;
    insertTimelineEntries(f, ["c"]);
    expect(serializeEditor(f)).toBe("# T\n\n## Zeitlinie\n\n- c\n");
  });
});
