import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import * as shelfApi from "../api/shelf";
import { createExtensions } from "../editor/extensions";
import { parseMarkdown } from "../editor/markdown";
import { COMMENTS_CHANGED, QuickComment } from "./QuickComment";

vi.mock("../api/shelf", () => ({ addComment: vi.fn() }));
const api = vi.mocked(shelfApi);

let editor: Editor;
function setup(select: boolean) {
  editor = new Editor({
    extensions: createExtensions({ resolveImage: (s) => s }),
    content: parseMarkdown("Der Drucker im 2. OG spinnt.\n"),
  });
  document.body.appendChild(editor.view.dom);
  if (select) {
    // "Drucker", in the editor and as the window's selection (what the user sees marked)
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 5, 12)));
    const text = editor.view.dom.querySelector("p")!.firstChild!;
    const range = document.createRange();
    range.setStart(text, 4);
    range.setEnd(text, 11);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  } else {
    window.getSelection()?.removeAllRanges();
  }
  const onError = vi.fn();
  render(<QuickComment editor={editor} pageId="B/01 K/01 S.md" onError={onError} />);
  return { onError };
}

describe("commenting with the right mouse button", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => {
    cleanup();
    editor.view.dom.remove();
    editor.destroy();
  });

  it("offers „Kommentieren“ on marked text and saves the comment for that passage", async () => {
    api.addComment.mockResolvedValue(undefined as never);
    setup(true);
    const changed = vi.fn();
    window.addEventListener(COMMENTS_CHANGED, changed);
    const opened = fireEvent.contextMenu(editor.view.dom.querySelector("p")!, { clientX: 100, clientY: 80 });
    expect(opened).toBe(false); // our menu instead of the browser's
    fireEvent.click(screen.getByRole("menuitem", { name: "Kommentieren" }));
    const box = screen.getByRole("dialog", { name: "Kommentar zur Stelle" });
    expect(box.textContent).toContain("Drucker");
    fireEvent.change(within(box).getByRole("textbox"), { target: { value: "Welcher Drucker genau?" } });
    await act(async () => {
      fireEvent.keyDown(within(box).getByRole("textbox"), { key: "Enter", ctrlKey: true });
    });
    expect(api.addComment).toHaveBeenCalledWith("B/01 K/01 S.md", "Drucker", "Welcher Drucker genau?");
    expect(changed).toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "Kommentar zur Stelle" })).toBeNull();
    window.removeEventListener(COMMENTS_CHANGED, changed);
  });

  it("leaves the usual menu alone without marked text", () => {
    setup(false);
    expect(fireEvent.contextMenu(editor.view.dom)).toBe(true);
    expect(screen.queryByRole("menuitem", { name: "Kommentieren" })).toBeNull();
  });

  it("leaves the usual menu alone when the editor only remembers an old selection", () => {
    setup(false);
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 5, 12)));
    window.getSelection()?.removeAllRanges();
    expect(fireEvent.contextMenu(editor.view.dom.querySelector("p")!)).toBe(true);
    expect(screen.queryByRole("menuitem", { name: "Kommentieren" })).toBeNull();
  });

  it("offers copying the marked text too", () => {
    const exec = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", { value: exec, configurable: true });
    setup(true);
    fireEvent.contextMenu(editor.view.dom.querySelector("p")!);
    fireEvent.click(screen.getByRole("menuitem", { name: "Kopieren" }));
    expect(exec).toHaveBeenCalledWith("copy");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("says when the comment could not be saved, and keeps the text", async () => {
    api.addComment.mockRejectedValue(new Error("keine Schreibrechte"));
    const { onError } = setup(true);
    fireEvent.contextMenu(editor.view.dom.querySelector("p")!);
    fireEvent.click(screen.getByRole("menuitem", { name: "Kommentieren" }));
    const box = screen.getByRole("dialog", { name: "Kommentar zur Stelle" });
    fireEvent.change(within(box).getByRole("textbox"), { target: { value: "x" } });
    await act(async () => {
      fireEvent.click(within(box).getByRole("button", { name: "Speichern" }));
    });
    expect(onError).toHaveBeenCalledWith(expect.stringContaining("keine Schreibrechte"));
    expect(within(box).getByRole("textbox")).toHaveValue("x");
  });

  it("Escape closes the box", () => {
    setup(true);
    fireEvent.contextMenu(editor.view.dom.querySelector("p")!);
    fireEvent.click(screen.getByRole("menuitem", { name: "Kommentieren" }));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Kommentar" }), { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Kommentar zur Stelle" })).toBeNull();
  });
});
