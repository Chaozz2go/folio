import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createRef, useState } from "react";
import { setSpellcheck } from "../ui/prefs";
import { PaperEditor, type PaperEditorHandle } from "./PaperEditor";
import * as shelfApi from "../api/shelf";
import { UnresolvedConflictError } from "./ConflictDialog";
import { requestJump } from "../search/jump";
import { requestEditAtEnd } from "./editRequest";

vi.mock("../api/shelf", () => ({
  readPage: vi.fn(),
  writePage: vi.fn(),
  saveImage: vi.fn(),
  saveFile: vi.fn(),
  importFile: vi.fn(),
  importImage: vi.fn(),
  linkTargets: vi.fn(),
  listVersions: vi.fn(),
  readVersion: vi.fn(),
  restoreVersion: vi.fn(),
  fileUrl: (p: string) => `asset://${p}`,
  bookAbsPath: (r: string, id: string) => `${r}/${id}`,
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("./LastEdit", () => ({ LastEdit: () => null, announceSaved: () => {} }));
const changed = vi.hoisted(() => ({ cb: null as null | ((ids: string[]) => void) }));
const app = vi.hoisted(() => ({ shelfPath: "C:/Regal", paneActive: true }));
vi.mock("../state/AppState", () => ({
  useApp: () => app,
  useShelfChanged: (cb: (ids: string[]) => void) => {
    changed.cb = cb;
  },
}));

vi.mock("../editor/diagram", async (orig) => ({
  ...(await orig<typeof import("../editor/diagram")>()),
  renderDiagram: vi.fn(() => new Promise(() => {})),
}));
const diagram = vi.mocked(await import("../editor/diagram"));
const api = vi.mocked(shelfApi);
const PAGE = "B/01 K/01 Seite.md";

async function renderEditor(md: string, extra: { warnSecrets?: boolean; people?: string[] } = {}) {
  api.readPage.mockResolvedValue(md);
  const ref = createRef<PaperEditorHandle>();
  const onDirtyChange = vi.fn();
  const onSaveError = vi.fn();
  const onError = vi.fn();
  const onPageGone = vi.fn();
  const onFollowLink = vi.fn();
  const ui = (
    <PaperEditor
      ref={ref}
      pageId={PAGE}
      bookId="B"
      onDirtyChange={onDirtyChange}
      onSaveError={onSaveError}
      onError={onError}
      onPageGone={onPageGone}
      onFollowLink={onFollowLink}
      warnSecrets={extra.warnSecrets}
      people={extra.people}
    />
  );
  const view = render(ui);
  await act(() => vi.advanceTimersByTimeAsync(0));
  return { ref, onDirtyChange, onSaveError, onError, onPageGone, onFollowLink, view };
}

async function externalChange(ids: string[], md: string | Error) {
  if (md instanceof Error) api.readPage.mockRejectedValue(md);
  else api.readPage.mockResolvedValue(md);
  await act(async () => {
    changed.cb!(ids);
    await vi.advanceTimersByTimeAsync(0);
  });
}

describe("PaperEditor", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    api.writePage.mockResolvedValue(undefined);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("puts the cursor into an empty page, ready to type", async () => {
    await renderEditor("");
    await act(() => vi.advanceTimersByTimeAsync(50)); // TipTap focuses on the next frame
    expect(document.activeElement).toBe(document.querySelector(".ProseMirror"));
  });

  it("warns about a password typed into a shared page, until dismissed", async () => {
    const { ref } = await renderEditor("Router\n", { warnSecrets: true });
    act(() => {
      ref.current!.editor!.commands.insertContentAt(ref.current!.editor!.state.doc.content.size, {
        type: "paragraph",
        content: [{ type: "text", text: "Passwort: Geheim123" }],
      });
    });
    await act(() => vi.advanceTimersByTimeAsync(700));
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Passwort: Ge");
    expect(alert).not.toHaveTextContent("Geheim123");
    fireEvent.click(screen.getByText("Ist kein Geheimnis"));
    act(() => {
      ref.current!.editor!.commands.insertContent(" ok");
    });
    await act(() => vi.advanceTimersByTimeAsync(700));
    expect(screen.queryByText("Ist kein Geheimnis")).toBeNull();
  });

  it("suggests the people of the team after @", async () => {
    const { ref } = await renderEditor("Aufgabe \n", { people: ["Anna Müller", "Tom"] });
    act(() => {
      ref.current!.editor!.chain().focus("end").insertContent(" @An").run();
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    const option = screen.getByRole("option", { name: /Anna Müller/ });
    expect(screen.queryByRole("option", { name: /Tom/ })).toBeNull();
    act(() => {
      fireEvent.mouseDown(option);
      fireEvent.click(option);
    });
    expect(ref.current!.editor!.getText()).toContain("@Anna Müller ");
  });

  it("after picking a name, offers to make it a task with date and rhythm", async () => {
    const { ref } = await renderEditor("Oben\n\n\n", { people: ["Patrick", "Tom"] });
    const ed = ref.current!.editor!;
    act(() => {
      ed.chain().focus("end").insertContent("@Pa").run();
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    const option = screen.getByRole("option", { name: /Patrick/ });
    act(() => {
      fireEvent.mouseDown(option);
      fireEvent.click(option);
    });
    const dialog = screen.getByRole("dialog", { name: "Aufgabe für Patrick" });
    expect(within(dialog).getByLabelText("Für")).toHaveValue("Patrick");
    fireEvent.change(within(dialog).getByLabelText("Aufgabe"), { target: { value: "Drucker tauschen" } });
    fireEvent.change(within(dialog).getByLabelText("Wiederholen"), { target: { value: "monatlich" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Als Aufgabe einfügen" }));
    const md = ed.getText();
    expect(md).toContain("Drucker tauschen @Patrick monatlich");
    expect(md.match(/@Patrick/g)).toHaveLength(1);
    expect(ed.state.doc.textContent).not.toContain("@Patrick Drucker");
    let tasks = 0;
    ed.state.doc.descendants((n) => {
      if (n.type.name === "taskItem") tasks++;
    });
    expect(tasks).toBe(1);
  });

  it("writes the checkbox anew when the name was picked inside one", async () => {
    const { ref } = await renderEditor("- [ ] Band wechseln \n", { people: ["Patrick"] });
    const ed = ref.current!.editor!;
    act(() => {
      // At the end of the checkbox's text ("Band wechseln " starts at 3).
      ed.chain()
        .focus()
        .setTextSelection(3 + "Band wechseln".length)
        .insertContent(" @Pa")
        .run();
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    const option = screen.getByRole("option", { name: /Patrick/ });
    act(() => {
      fireEvent.mouseDown(option);
      fireEvent.click(option);
    });
    const dialog = screen.getByRole("dialog", { name: "Aufgabe für Patrick" });
    expect(within(dialog).getByLabelText("Aufgabe")).toHaveValue("Band wechseln");
    fireEvent.change(within(dialog).getByLabelText("Wiederholen"), { target: { value: "jeden Montag" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Als Aufgabe einfügen" }));
    const items: string[] = [];
    ed.state.doc.descendants((n) => {
      if (n.type.name === "taskItem") items.push(n.textContent);
    });
    expect(items).toEqual(["Band wechseln @Patrick jeden Montag"]);
  });

  it("leaves the task above alone when the name was picked in a point below it", async () => {
    const { ref } = await renderEditor("- [ ] Eltern Aufgabe\n  - Unterpunkt \n", { people: ["Patrick"] });
    const ed = ref.current!.editor!;
    let at = 0;
    ed.state.doc.descendants((n, p) => {
      if (n.isText && n.text?.startsWith("Unterpunkt")) at = p + "Unterpunkt".length;
    });
    act(() => {
      ed.chain().focus().setTextSelection(at).insertContent(" @Pa").run();
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    const option = screen.getByRole("option", { name: /Patrick/ });
    act(() => {
      fireEvent.mouseDown(option);
      fireEvent.click(option);
    });
    const dialog = screen.getByRole("dialog", { name: "Aufgabe für Patrick" });
    expect(within(dialog).getByLabelText("Aufgabe")).toHaveValue("");
    fireEvent.change(within(dialog).getByLabelText("Aufgabe"), { target: { value: "Toner" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Als Aufgabe einfügen" }));
    expect(ed.state.doc.textContent).toContain("Eltern Aufgabe");
    expect(ed.state.doc.textContent).toContain("Toner @Patrick");
  });

  it("offers no task for a name in a heading", async () => {
    const { ref } = await renderEditor("# Titel \n", { people: ["Patrick"] });
    const ed = ref.current!.editor!;
    act(() => {
      ed.chain()
        .focus()
        .setTextSelection(1 + "Titel".length)
        .insertContent(" @Pa")
        .run();
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    const option = screen.getByRole("option", { name: /Patrick/ });
    act(() => {
      fireEvent.mouseDown(option);
      fireEvent.click(option);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(ed.getText()).toContain("@Patrick");
  });

  it("keeps a plain mention with „Nur erwähnen“", async () => {
    const { ref } = await renderEditor("Frag \n", { people: ["Patrick"] });
    const ed = ref.current!.editor!;
    act(() => {
      ed.chain().focus("end").insertContent("@Pa").run();
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    const option = screen.getByRole("option", { name: /Patrick/ });
    act(() => {
      fireEvent.mouseDown(option);
      fireEvent.click(option);
    });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Nur erwähnen" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(ed.getText()).toContain("Frag @Patrick");
    let tasks = 0;
    ed.state.doc.descendants((n) => {
      if (n.type.name === "taskItem") tasks++;
    });
    expect(tasks).toBe(0);
  });

  it("checks spelling in German unless switched off in the settings", async () => {
    await renderEditor("Hallo\n");
    const body = document.querySelector(".ProseMirror")!;
    expect(body).toHaveAttribute("spellcheck", "true");
    expect(body).toHaveAttribute("lang", "de");
    act(() => setSpellcheck(false));
    expect(body).toHaveAttribute("spellcheck", "false");
    act(() => setSpellcheck(true));
  });

  it("leaves Ctrl+F to the other book when two are side by side and this one is not in front", async () => {
    app.paneActive = false;
    try {
      await renderEditor("eins zwei eins\n");
      act(() => {
        fireEvent.keyDown(document.body, { key: "f", ctrlKey: true });
      });
      expect(screen.queryByRole("textbox", { name: "Suchen" })).toBeNull();
    } finally {
      app.paneActive = true;
    }
  });

  it("opens find and replace with Ctrl+F and highlights the matches", async () => {
    await renderEditor("eins zwei eins\n");
    act(() => {
      fireEvent.keyDown(document.querySelector(".ProseMirror")!, { key: "f", ctrlKey: true });
    });
    const input = screen.getByRole("textbox", { name: "Suchen" });
    act(() => fireEvent.change(input, { target: { value: "eins" } }));
    expect(screen.getByText("1 / 2")).toBeInTheDocument();
    expect(document.querySelectorAll(".find-match")).toHaveLength(2);
  });

  it("jumps to the search match when opened from the search", async () => {
    requestJump(PAGE, "gleich bleiben, ermüden");
    const { ref } = await renderEditor("Oben gleich.\n\nWenn sie gleich bleiben, ermüden sie.\n");
    await act(() => vi.advanceTimersByTimeAsync(50));
    const ed = ref.current!.editor!;
    const { from, to } = ed.state.selection;
    expect(ed.state.doc.textBetween(from, to)).toBe("gleich bleiben, ermüden");
  });

  it("lights up the line it jumped to for a moment", async () => {
    requestJump(PAGE, "Drucker tauschen");
    const { ref } = await renderEditor("- [ ] Erst\n- [ ] @Patrick Drucker tauschen\n");
    await act(() => vi.advanceTimersByTimeAsync(50));
    const lit = ref.current!.editor!.view.dom.querySelector(".jump-flash");
    expect(lit?.textContent).toContain("Drucker tauschen");
    await act(() => vi.advanceTimersByTimeAsync(2500));
    expect(ref.current!.editor!.view.dom.querySelector(".jump-flash")).toBeNull();
  });

  it("jumps within the page that is already open", async () => {
    const { ref } = await renderEditor("Eins.\n\nZwei drei.\n");
    await act(async () => {
      requestJump(PAGE, "drei");
      await vi.advanceTimersByTimeAsync(50);
    });
    const ed = ref.current!.editor!;
    const { from, to } = ed.state.selection;
    expect(ed.state.doc.textBetween(from, to)).toBe("drei");
  });

  it("restores an earlier version from the history and shows it without saving", async () => {
    api.listVersions.mockResolvedValue([{ id: "1000", time: 1000 }]);
    api.readVersion.mockResolvedValue("Alte Fassung\n");
    api.restoreVersion.mockResolvedValue("Alte Fassung\n");
    const { ref } = await renderEditor("Neue Fassung\n");
    fireEvent.click(screen.getByRole("button", { name: "Weitere Befehle" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Verlauf" }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    fireEvent.click(screen.getByRole("button", { name: "Diese Fassung wiederherstellen" }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(api.restoreVersion).toHaveBeenCalledWith(PAGE, "1000");
    expect(ref.current!.editor!.getText()).toBe("Alte Fassung");
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(api.writePage).not.toHaveBeenCalled();
  });

  it("does not grab focus for a page with content", async () => {
    await renderEditor("# Hallo\n");
    expect(document.activeElement).not.toBe(document.querySelector(".ProseMirror"));
  });

  it("typing [[ opens the link picker and inserts the picked reference", async () => {
    api.linkTargets.mockResolvedValue([
      { kind: "page", id: "L/01 K/01 Shell.md", label: "L › K › Shell", href: "../../L/01%20K/01%20Shell.md" },
    ]);
    const { ref } = await renderEditor("Siehe\n");
    const ed = ref.current!.editor!;
    act(() => {
      ed.commands.focus("end");
      ed.commands.insertContent(" ");
    });
    const view = ed.view;
    const typeChar = (ch: string) =>
      act(() => {
        const { from, to } = view.state.selection;
        const handled = view.someProp("handleTextInput", (f) => f(view, from, to, ch, () => view.state.tr));
        if (!handled) view.dispatch(view.state.tr.insertText(ch, from, to));
      });
    typeChar("[");
    typeChar("[");
    await act(() => vi.advanceTimersByTimeAsync(0));
    const input = screen.getByLabelText("Verweis-Ziel suchen");
    fireEvent.keyDown(input, { key: "Enter" });
    await act(() => ref.current!.flush());
    expect(api.writePage).toHaveBeenLastCalledWith(PAGE, "Siehe [Shell](../../L/01%20K/01%20Shell.md)\n");
  });

  async function paste(ref: ReturnType<typeof createRef<PaperEditorHandle>>, file: File) {
    const view = ref.current!.editor!.view;
    await act(async () => {
      view.someProp("handlePaste", (f) =>
        f(view, { clipboardData: { files: [file] }, preventDefault() {} } as unknown as ClipboardEvent, null as never),
      );
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(() => ref.current!.flush());
  }

  it("pastes music as an embedded player and other files as a link", async () => {
    api.saveFile.mockImplementation(async (_b, name) => `../dateien/${name}`);
    const { ref } = await renderEditor("");
    await paste(ref, new File(["a"], "lied.mp3", { type: "audio/mpeg" }));
    expect(api.saveFile).toHaveBeenCalledWith("B", "lied.mp3", expect.any(Uint8Array));
    expect(api.writePage).toHaveBeenLastCalledWith(PAGE, "![lied.mp3](../dateien/lied.mp3)\n");
    await paste(ref, new File(["z"], "notes.zip", { type: "application/zip" }));
    expect(api.writePage).toHaveBeenLastCalledWith(PAGE, expect.stringContaining("[📎 notes.zip](../dateien/notes.zip)"));
  });

  it("follows a link on Ctrl+click", async () => {
    const { onFollowLink } = await renderEditor("[Shell](../../L/01%20K/01%20Shell.md)\n");
    const a = document.querySelector(".ProseMirror a")!;
    fireEvent.click(a, { ctrlKey: true });
    expect(onFollowLink).toHaveBeenCalledWith("../../L/01%20K/01%20Shell.md");
  });

  it("does not follow a link on a plain click", async () => {
    const { onFollowLink } = await renderEditor("[Shell](../../L/x.md)\n");
    fireEvent.click(document.querySelector(".ProseMirror a")!);
    expect(onFollowLink).not.toHaveBeenCalled();
  });

  it("never saves a page that was only loaded", async () => {
    await renderEditor("---\ntitle: x\n---\n# Hallo\n\n<div>html</div>\n");
    expect(screen.getByText("Hallo")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(api.writePage).not.toHaveBeenCalled();
  });

  it("does not save tables, task lists or CRLF files on load", async () => {
    await renderEditor("| a | b |\r\n| --- | --- |\r\n| 1 | 2 |\r\n\r\n- [ ] offen\r\n- [x] fertig\r\n");
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(api.writePage).not.toHaveBeenCalled();
  });

  it("lets the language of a code block be chosen and saves it after the fence", async () => {
    await renderEditor("```\nprint(1)\n```\n");
    const select = screen.getByRole("combobox", { name: "Programmiersprache" }) as HTMLSelectElement;
    expect(select.value).toBe("");
    fireEvent.change(select, { target: { value: "python" } });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(api.writePage).toHaveBeenCalledTimes(1);
    expect(api.writePage.mock.calls[0][1]).toBe("```python\nprint(1)\n```\n");
    expect(document.querySelector(".code-block .hljs-built_in")?.textContent).toBe("print");
  });

  it("numbers the lines of a code block and copies its text", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { ref } = await renderEditor("```python\na = 1\nb = 2\n```\n");
    expect(document.querySelector(".code-gutter")!.textContent).toBe("1\n2");
    act(() => {
      const ed = ref.current!.editor!;
      // End of the code block's text (the editor keeps an empty paragraph after it).
      ed.view.dispatch(ed.state.tr.insertText("\nc = 3", 1 + ed.state.doc.firstChild!.content.size));
    });
    expect(document.querySelector(".code-gutter")!.textContent).toBe("1\n2\n3");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Code kopieren" }));
    });
    expect(writeText).toHaveBeenCalledWith("a = 1\nb = 2\nc = 3");
  });

  it("opens the block menu with / and inserts the chosen block", async () => {
    const { ref } = await renderEditor("Hallo\n");
    const ed = ref.current!.editor!;
    act(() => {
      ed.chain().focus("end").splitBlock().run();
    });
    act(() => {
      ed.view.dispatch(ed.state.tr.insertText("/war"));
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    const menu = screen.getByRole("listbox", { name: "Block einfügen" });
    expect(within(menu).getByRole("option", { name: /Warnung/ })).toHaveAttribute("aria-selected", "true");
    act(() => {
      fireEvent.keyDown(ed.view.dom, { key: "Enter" });
    });
    expect(screen.queryByRole("listbox", { name: "Block einfügen" })).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(api.writePage.mock.calls[api.writePage.mock.calls.length - 1][1]).toBe("Hallo\n\n> [!WARNING]\n>\n");
  });

  it("draws a Mermaid block as a diagram and shows errors in it", async () => {
    diagram.renderDiagram.mockResolvedValueOnce('<svg data-testid="bild"></svg>');
    await renderEditor("```mermaid\nflowchart LR\n  A --> B\n```\n");
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(diagram.renderDiagram).toHaveBeenCalledWith("flowchart LR\n  A --> B");
    expect(document.querySelector(".code-diagram [data-testid=bild]")).not.toBeNull();
    expect(document.querySelector(".code-block")).toHaveAttribute("data-language", "mermaid");
    cleanup();
    diagram.renderDiagram.mockRejectedValueOnce(new Error("Parse error on line 2\n----^"));
    await renderEditor("```mermaid\nkaputt\n```\n");
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(document.querySelector(".code-diagram")).toHaveTextContent("Diagramm-Fehler: Parse error on line 2");
  });

  it("shows an unlisted fence language without changing it", async () => {
    await renderEditor("```brainfuck\n+\n```\n");
    const select = screen.getByRole("combobox", { name: "Programmiersprache" }) as HTMLSelectElement;
    expect(select.value).toBe("brainfuck");
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(api.writePage).not.toHaveBeenCalled();
  });

  it("saves once after a user edit, keeping the front matter", async () => {
    const { ref, onDirtyChange } = await renderEditor("---\ntitle: x\n---\n# Hallo\n");
    act(() => {
      ref.current!.editor!.commands.insertContent("x");
    });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(api.writePage).toHaveBeenCalledTimes(1);
    const [id, content] = api.writePage.mock.calls[0];
    expect(id).toBe(PAGE);
    expect(content.startsWith("---\ntitle: x\n---\n")).toBe(true);
    expect(content).toContain("x");
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(api.writePage).toHaveBeenCalledTimes(1);
  });

  it("flush writes pending edits immediately", async () => {
    const { ref } = await renderEditor("Text\n");
    act(() => {
      ref.current!.editor!.commands.insertContent("!");
    });
    await act(() => ref.current!.flush());
    expect(api.writePage).toHaveBeenCalledTimes(1);
  });

  it("has the keyboard shortcuts and input rules enabled", async () => {
    const { ref } = await renderEditor("");
    const names = ref.current!.editor!.extensionManager.extensions.map((e) => e.name);
    for (const n of [
      "bold",
      "italic",
      "underline",
      "undoRedo",
      "heading",
      "bulletList",
      "orderedList",
      "taskItem",
      "blockquote",
      "codeBlock",
    ]) {
      expect(names).toContain(n);
    }
  });

  it("replaces the content silently when the page changed externally and is clean", async () => {
    await renderEditor("Alt\n");
    await externalChange([PAGE], "Neu\r\n");
    expect(screen.getByText("Neu")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(api.writePage).not.toHaveBeenCalled();
  });

  it("ignores a chapter event when the page content is unchanged", async () => {
    const { ref } = await renderEditor("Gleich\n");
    await externalChange(["B/01 K"], "Gleich\n");
    expect(screen.getByText("Gleich")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(ref.current!.editor!.isEditable).toBe(true);
  });

  it("ignores events for other pages", async () => {
    await renderEditor("Alt\n");
    await externalChange(["B/01 K/02 Andere.md"], "Neu\n");
    expect(api.readPage).toHaveBeenCalledTimes(1);
  });

  it("asks on conflict and loads the other version without saving", async () => {
    const { ref } = await renderEditor("Alt\n");
    act(() => {
      ref.current!.editor!.commands.insertContent("Meins");
    });
    await externalChange([PAGE], "Fremd\n");
    expect(screen.getByText("Diese Seite wurde außerhalb der App geändert.")).toBeInTheDocument();
    // autosave is held while the dialog is open
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(api.writePage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Andere Fassung laden"));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText("Fremd")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(api.writePage).not.toHaveBeenCalled();
  });

  it("takes timeline entries of others over while I type, without a conflict", async () => {
    const md = "---\nnummer: INC-2026-0001\n---\n# T\n\nText\n\n## Zeitlinie\n\n- **1** a\n";
    const { ref } = await renderEditor(md);
    act(() => {
      ref.current!.editor!.chain().setTextSelection(6).insertContent("Mein ").run();
    });
    await externalChange([PAGE], md.replace("- **1** a\n", "- **1** a\n- **2** Anna: b\n"));
    expect(screen.queryByText("Diese Seite wurde außerhalb der App geändert.")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    const calls = api.writePage.mock.calls;
    const saved = calls[calls.length - 1][1];
    expect(saved).toContain("nummer: INC-2026-0001");
    expect(saved).toContain("Mein ");
    expect(saved).toContain("- **1** a\n- **2** Anna: b\n");
  });

  it("keeps my version on conflict by writing it", async () => {
    const { ref } = await renderEditor("Alt\n");
    act(() => {
      ref.current!.editor!.commands.insertContent("Meins");
    });
    await externalChange([PAGE], "Fremd\n");
    fireEvent.click(screen.getByText("Meine Fassung behalten"));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(api.writePage).toHaveBeenCalledTimes(1);
    expect(api.writePage.mock.calls[0][1]).toContain("Meins");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("reports a deleted page and never writes it back", async () => {
    const { ref, onPageGone, view } = await renderEditor("Alt\n");
    act(() => {
      ref.current!.editor!.commands.insertContent("Meins");
    });
    await externalChange([PAGE], new Error("not found: " + PAGE));
    expect(onPageGone).toHaveBeenCalledTimes(1);
    view.unmount();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(api.writePage).not.toHaveBeenCalled();
  });

  it("reports a failing flush on unmount through onSaveError", async () => {
    const { ref, onSaveError, view } = await renderEditor("Text\n");
    act(() => {
      ref.current!.editor!.commands.insertContent("!");
    });
    api.writePage.mockRejectedValue(new Error("disk full"));
    view.unmount();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(onSaveError).toHaveBeenCalledWith(expect.stringContaining("disk full"));
  });

  it("keeps a UTF-8 BOM out of the text and writes it back", async () => {
    const { ref } = await renderEditor("﻿# Hallo\n\nText\n");
    expect(screen.getByRole("heading", { name: "Hallo" })).toBeInTheDocument();
    act(() => {
      ref.current!.editor!.commands.insertContent("x");
    });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    const content = api.writePage.mock.calls[0][1];
    expect(content.startsWith("﻿# ")).toBe(true);
    expect(content.slice(1)).not.toContain("﻿");
    expect(content).not.toContain("\\#");
  });

  describe("pages the editor cannot save losslessly", () => {
    const BANNER = /Diese Seite enthält Inhalte \(HTML, Kommentare oder Fußnoten\)/;

    it("open read-only with a banner until the user unlocks them", async () => {
      const { ref } = await renderEditor("# T\n\n<details>\n<summary>Mehr</summary>\n\nx\n</details>\n");
      expect(screen.getByText(BANNER)).toBeInTheDocument();
      expect(ref.current!.editor!.isEditable).toBe(false);
      expect(screen.getByLabelText("Fett (Strg+B)")).toBeDisabled();
      act(() => {
        ref.current!.editor!.chain().insertContent("x").run();
      });
      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(api.writePage).not.toHaveBeenCalled();

      fireEvent.click(screen.getByText("Trotzdem bearbeiten"));
      expect(screen.queryByText(BANNER)).toBeNull();
      expect(ref.current!.editor!.isEditable).toBe(true);
      act(() => {
        ref.current!.editor!.commands.insertContent("y");
      });
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(api.writePage).toHaveBeenCalledTimes(1);
    });

    it("also footnotes and comments, but not plain pages", async () => {
      await renderEditor("Satz[^1].\n\n[^1]: Fußnote\n");
      expect(screen.getByText(BANNER)).toBeInTheDocument();
      cleanup();
      await renderEditor("Text\n\n<!-- Notiz -->\n");
      expect(screen.getByText(BANNER)).toBeInTheDocument();
      cleanup();
      const { ref } = await renderEditor("<u>Wichtig</u>\n\n```html\n<div>x</div>\n```\n");
      expect(screen.queryByText(BANNER)).toBeNull();
      expect(ref.current!.editor!.isEditable).toBe(true);
    });

    it("front matter is not checked", async () => {
      await renderEditor("---\nnotiz: <div>\n---\n# T\n");
      expect(screen.queryByText(BANNER)).toBeNull();
    });
  });

  describe("own saves echoed by the watcher", () => {
    it("an echo of the last save is a no-op", async () => {
      const { ref } = await renderEditor("Alt\n");
      act(() => {
        ref.current!.editor!.commands.insertContent("x");
      });
      await act(() => vi.advanceTimersByTimeAsync(1000));
      const saved = api.writePage.mock.calls[0][1];
      const reload = vi.spyOn(ref.current!.editor!, "chain");
      await externalChange([PAGE], saved);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(reload).not.toHaveBeenCalled();
      expect(ref.current!.editor!.isEditable).toBe(true);
    });

    it("an echo arriving before the save resolved is a no-op, even with newer edits", async () => {
      let finishWrite!: () => void;
      api.writePage.mockImplementationOnce(() => new Promise<void>((r) => (finishWrite = r)));
      const { ref } = await renderEditor("Alt\n");
      act(() => {
        ref.current!.editor!.commands.insertContent("x");
      });
      await act(() => vi.advanceTimersByTimeAsync(1000));
      const writing = api.writePage.mock.calls[0][1];
      act(() => {
        ref.current!.editor!.commands.insertContent("y");
      });
      // the file already holds `writing`, the promise has not resolved yet
      await externalChange([PAGE], writing);
      expect(screen.queryByRole("dialog")).toBeNull();
      await act(async () => {
        finishWrite();
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(api.writePage).toHaveBeenCalledTimes(2);
      expect(api.writePage.mock.calls[1][1]).toContain("y");
    });

    it("a clean page is not reloaded by the echo of an in-flight save", async () => {
      let finishWrite!: () => void;
      api.writePage.mockImplementationOnce(() => new Promise<void>((r) => (finishWrite = r)));
      const { ref } = await renderEditor("Alt\n");
      act(() => {
        ref.current!.editor!.commands.insertContent("x");
      });
      await act(() => vi.advanceTimersByTimeAsync(1000));
      const reload = vi.spyOn(ref.current!.editor!, "chain");
      await externalChange([PAGE], api.writePage.mock.calls[0][1]);
      await act(async () => finishWrite());
      expect(reload).not.toHaveBeenCalled();
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("an external change right after an own save of a dirty page asks", async () => {
      const { ref } = await renderEditor("Alt\n");
      act(() => {
        ref.current!.editor!.commands.insertContent("x");
      });
      await act(() => vi.advanceTimersByTimeAsync(1000));
      act(() => {
        ref.current!.editor!.commands.insertContent("y");
      });
      await externalChange([PAGE], "Fremd\n");
      expect(screen.getByText("Diese Seite wurde außerhalb der App geändert.")).toBeInTheDocument();
    });
  });

  it("refuses to flush while the conflict dialog is open, without writing", async () => {
    const { ref } = await renderEditor("Alt\n");
    act(() => {
      ref.current!.editor!.commands.insertContent("Meins");
    });
    await externalChange([PAGE], "Fremd\n");
    await act(async () => {
      await expect(ref.current!.flush()).rejects.toBeInstanceOf(UnresolvedConflictError);
    });
    expect(api.writePage).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    // after the decision flushing works again
    fireEvent.click(screen.getByText("Meine Fassung behalten"));
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => ref.current!.flush());
    expect(api.writePage).toHaveBeenCalledTimes(1);
  });

  it("is not editable while readOnly", async () => {
    const { ref, view } = await renderEditor("Text\n");
    expect(ref.current!.editor!.isEditable).toBe(true);
    view.rerender(
      <PaperEditor
        ref={ref}
        pageId={PAGE}
        bookId="B"
        onDirtyChange={vi.fn()}
        onSaveError={vi.fn()}
        onError={vi.fn()}
        onPageGone={vi.fn()}
        readOnly
      />,
    );
    expect(ref.current!.editor!.isEditable).toBe(false);
    const bold = screen.getByLabelText("Fett (Strg+B)");
    expect(bold).toBeDisabled();
    fireEvent.click(bold);
    // even a command run behind the toolbar's back schedules no save
    act(() => {
      ref.current!.editor!.chain().insertContent("x").run();
    });
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(api.writePage).not.toHaveBeenCalled();
  });

  describe("reading and editing", () => {
    // The switch itself ("Bearbeiten" / "Fertig") sits in the book view; here a stand-in.
    function Switchable({ start = false, onFollowLink = vi.fn() }: { start?: boolean; onFollowLink?(h: string): void }) {
      const [editing, setEditing] = useState(start);
      return (
        <>
          <button type="button" onClick={() => setEditing((e) => !e)}>
            Umschalten
          </button>
          <PaperEditor
            pageId={PAGE}
            bookId="B"
            onDirtyChange={vi.fn()}
            onSaveError={vi.fn()}
            onError={vi.fn()}
            onPageGone={vi.fn()}
            onFollowLink={onFollowLink}
            editing={editing}
            onEditingChange={setEditing}
          />
        </>
      );
    }

    async function show(md: string, props: { start?: boolean; onFollowLink?(h: string): void } = {}) {
      api.readPage.mockResolvedValue(md);
      render(<Switchable {...props} />);
      await act(() => vi.advanceTimersByTimeAsync(0));
    }

    const pageEl = () => document.querySelector(".ProseMirror") as HTMLElement;

    it("opens a page for reading only, without the formatting toolbar", async () => {
      await show("# Hallo\n");
      expect(pageEl()).toHaveAttribute("contenteditable", "false");
      expect(screen.queryByRole("toolbar", { name: "Formatierung" })).toBeNull();
    });

    it("shows the toolbar and takes input while editing", async () => {
      await show("# Hallo\n");
      fireEvent.click(screen.getByRole("button", { name: "Umschalten" }));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(pageEl()).toHaveAttribute("contenteditable", "true");
      expect(screen.getByRole("toolbar", { name: "Formatierung" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Umschalten" }));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(pageEl()).toHaveAttribute("contenteditable", "false");
      expect(screen.queryByRole("toolbar", { name: "Formatierung" })).toBeNull();
    });

    it("toggles with Ctrl+E", async () => {
      await show("# Hallo\n");
      fireEvent.keyDown(window, { key: "e", ctrlKey: true });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(pageEl()).toHaveAttribute("contenteditable", "true");
      fireEvent.keyDown(window, { key: "e", ctrlKey: true });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(pageEl()).toHaveAttribute("contenteditable", "false");
    });

    it("opens a note asked for in edit mode, with the cursor at its end", async () => {
      requestEditAtEnd(PAGE);
      await show("## 08:15\n\nDrucker spinnt\n\n## 11:40\n");
      expect(pageEl()).toHaveAttribute("contenteditable", "true");
      // only once: opening it again reads
      cleanup();
      await show("## 08:15\n");
      expect(pageEl()).toHaveAttribute("contenteditable", "false");
    });

    it("takes the request when the note is open already: reads it again and starts typing at its end", async () => {
      await show("## 08:15\n\nDrucker\n");
      expect(pageEl()).toHaveAttribute("contenteditable", "false");
      api.readPage.mockResolvedValue("## 08:15\n\nDrucker\n\n## 11:40\n");
      await act(async () => {
        requestEditAtEnd(PAGE);
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(pageEl().textContent).toContain("11:40");
      expect(pageEl()).toHaveAttribute("contenteditable", "true");
    });

    it("opens an empty page straight in edit mode", async () => {
      await show("");
      expect(pageEl()).toHaveAttribute("contenteditable", "true");
    });

    it("follows a link with a plain click while reading", async () => {
      const onFollowLink = vi.fn();
      await show("[Ziel](../02%20S.md)\n", { onFollowLink });
      fireEvent.click(document.querySelector(".ProseMirror a")!);
      expect(onFollowLink).toHaveBeenCalledWith("../02%20S.md");
    });

    it("does not show the lock notice until the user wants to edit", async () => {
      await show("<details>x</details>\n");
      expect(screen.queryByText(/nicht\s+verlustfrei/)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Umschalten" }));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(screen.getByText(/nicht\s+verlustfrei/)).toBeInTheDocument();
      expect(pageEl()).toHaveAttribute("contenteditable", "false");
    });
  });

  describe("text size", () => {
    beforeEach(() => localStorage.clear());

    const sheet = () => document.querySelector(".paper") as HTMLElement;

    it("zooms the text with Ctrl+wheel and Ctrl +/-/0", async () => {
      await renderEditor("Text\n");
      const desk = document.querySelector(".paper-bg")!;
      act(() => {
        desk.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true }));
      });
      expect(sheet().style.getPropertyValue("--page-zoom")).toBe("1.1");
      fireEvent.keyDown(window, { key: "+", ctrlKey: true });
      expect(sheet().style.getPropertyValue("--page-zoom")).toBe("1.2");
      expect(screen.getByRole("button", { name: "120 %" })).toBeInTheDocument();
      fireEvent.keyDown(window, { key: "0", ctrlKey: true });
      expect(sheet().style.getPropertyValue("--page-zoom")).toBe("1");
      expect(localStorage.getItem("folio.textZoom")).toBe("1");
    });
  });
});
