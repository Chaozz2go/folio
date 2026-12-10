import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import * as shelfApi from "../api/shelf";
import { createExtensions } from "../editor/extensions";
import { parseMarkdown, serializeEditor } from "../editor/markdown";
import type { PageHeaderContext } from "../book/PaperEditor";
import { LogbookBar } from "./LogbookBar";

vi.mock("../api/shelf", () => ({ appendLog: vi.fn(), saveImage: vi.fn(), saveFile: vi.fn() }));
const api = vi.mocked(shelfApi);

let editor: Editor;
function setup(editable: boolean) {
  editor = new Editor({
    extensions: createExtensions({ resolveImage: (s) => s }),
    content: parseMarkdown("# DC01\n\n## Logbuch\n\n- **01.12.2026 09:00** Anna: alt\n"),
  });
  const ctx: PageHeaderContext = {
    frontMatter: "",
    setFrontMatter: vi.fn(),
    editable,
    editor,
    reload: vi.fn().mockResolvedValue(undefined),
  };
  render(<LogbookBar ctx={ctx} pageId="L/01 Server/01 DC01.md" bookId="L" server="DC01" userName="Chris" onError={vi.fn()} />);
  return ctx;
}

// Every test starts without a draft from the one before.
import { forgetDrafts } from "../incident/EntryComposer";
afterEach(() => forgetDrafts());

describe("LogbookBar", () => {
  afterEach(() => {
    cleanup();
    editor?.destroy();
  });

  it("enters a server's entry at the top while editing, with its kind", async () => {
    setup(true);
    fireEvent.click(screen.getByRole("radio", { name: /Wartung/ }));
    const input = screen.getByLabelText("Neuer Eintrag im Logbuch von DC01");
    fireEvent.change(input, { target: { value: "Updates eingespielt" } });
    await act(async () => fireEvent.keyDown(input, { key: "Enter" }));
    expect(serializeEditor(editor)).toMatch(
      /## Logbuch\n\n- \*\*\d\d\.\d\d\.\d{4} \d\d:\d\d\*\* Chris · Wartung: Updates eingespielt\n- \*\*01\.12\.2026/,
    );
    expect(api.appendLog).not.toHaveBeenCalled();
  });

  it("writes straight into the file while only reading", async () => {
    api.appendLog.mockResolvedValue(undefined);
    const ctx = setup(false);
    const input = screen.getByLabelText("Neuer Eintrag im Logbuch von DC01");
    fireEvent.change(input, { target: { value: "Neustart" } });
    await act(async () => fireEvent.keyDown(input, { key: "Enter" }));
    expect(api.appendLog).toHaveBeenCalledWith("L/01 Server/01 DC01.md", "Neustart", null, expect.any(Date));
    expect(ctx.reload).toHaveBeenCalled();
  });
});
