import { afterEach, describe, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/core";
import { createExtensions } from "../editor/extensions";
import { serializeEditor } from "../editor/markdown";
import { insertLogEntries, insertPlanTask } from "../logbook/logbook";

const PAGE =
  "# DC01\n\n## Wartung\n\n- [ ] Updates einspielen monatlich bis 15.12.2026\n- [ ] Band wechseln\n\n## Logbuch\n\n- **01.12.2026 09:00** Chris: alt\n";

const editors: Editor[] = [];
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

function editorFor(md: string, logbook: boolean) {
  const done = vi.fn((editor: Editor, line: string) => insertLogEntries(editor, [`**heute** Anna · Wartung: ${line}`]));
  const editor = new Editor({
    extensions: createExtensions({ resolveImage: (s) => s, maintenance: () => logbook, onMaintenanceDone: done }),
    content: md,
    contentType: "markdown",
  });
  editors.push(editor);
  return { editor, done };
}

/** Ticks the n-th task off as a click would. */
function tick(editor: Editor, n: number) {
  let at = -1;
  let i = 0;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "taskItem" && i++ === n) at = pos;
  });
  editor.view.dispatch(editor.state.tr.setNodeMarkup(at, undefined, { checked: true }));
}

describe("RecurringTasks: a server's maintenance", () => {
  it("takes the next turn in place and notes it in the logbook", async () => {
    const { editor, done } = editorFor(PAGE, true);
    tick(editor, 0);
    await Promise.resolve();
    expect(done).toHaveBeenCalledWith(editor, "Updates einspielen monatlich bis 15.12.2026");
    const md = serializeEditor(editor);
    expect(md).toContain("## Wartung\n\n- [ ] Updates einspielen monatlich bis 15.01.2027\n- [ ] Band wechseln\n\n## Logbuch");
    expect(md).not.toContain("[x]");
    expect(md).toContain("- **heute** Anna · Wartung: Updates einspielen monatlich bis 15.12.2026\n- **01.12.2026 09:00**");
  });

  it("lets a one-off maintenance go", async () => {
    const { editor, done } = editorFor(PAGE, true);
    tick(editor, 1);
    await Promise.resolve();
    expect(done).toHaveBeenCalledOnce();
    expect(serializeEditor(editor)).toContain(
      "- [ ] Updates einspielen monatlich bis 15.12.2026\n\n## Logbuch\n\n- **heute** Anna · Wartung: Band wechseln\n",
    );
  });

  it("leaves other books as they were", async () => {
    const { editor, done } = editorFor(PAGE, false);
    tick(editor, 0);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    expect(serializeEditor(editor)).toContain(
      "- [x] Updates einspielen monatlich bis 15.12.2026\n- [ ] Updates einspielen monatlich bis 15.01.2027",
    );
  });

  it("plans a maintenance above the logbook", () => {
    const { editor } = editorFor("# FS01\n\n## Logbuch\n\n- **01.12.2026 09:00** Chris: alt\n", true);
    expect(insertPlanTask(editor, "Backup prüfen wöchentlich bis 14.12.2026")).toBe(true);
    expect(serializeEditor(editor)).toBe(
      "# FS01\n\n## Wartung\n\n- [ ] Backup prüfen wöchentlich bis 14.12.2026\n\n## Logbuch\n\n- **01.12.2026 09:00** Chris: alt\n",
    );
    insertPlanTask(editor, "RAID prüfen");
    expect(serializeEditor(editor)).toContain("- [ ] Backup prüfen wöchentlich bis 14.12.2026\n- [ ] RAID prüfen\n\n## Logbuch");
  });
});
