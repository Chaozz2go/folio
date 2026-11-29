import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { PaperEditor, type PaperEditorHandle } from "./PaperEditor";
import * as shelfApi from "../api/shelf";

vi.mock("../api/shelf", () => ({
  readPage: vi.fn(),
  writePage: vi.fn(),
  saveImage: vi.fn(),
  importImage: vi.fn(),
  fileUrl: (p: string) => `asset://${p}`,
  bookAbsPath: (r: string, id: string) => `${r}/${id}`,
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("../state/AppState", () => ({ useApp: () => ({ shelfPath: "C:/Regal" }) }));

const api = vi.mocked(shelfApi);
const PAGE = "B/01 K/01 Seite.md";

async function renderEditor(md: string) {
  api.readPage.mockResolvedValue(md);
  const ref = createRef<PaperEditorHandle>();
  const onDirtyChange = vi.fn();
  render(<PaperEditor ref={ref} pageId={PAGE} bookId="B" onDirtyChange={onDirtyChange} />);
  await act(() => vi.advanceTimersByTimeAsync(0));
  return { ref, onDirtyChange };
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

  it("never saves a page that was only loaded", async () => {
    await renderEditor("---\ntitle: x\n---\n# Hallo\n\n<div>html</div>\n");
    expect(screen.getByText("Hallo")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(api.writePage).not.toHaveBeenCalled();
  });

  it("does not save tables, task lists or CRLF files on load", async () => {
    await renderEditor(
      "| a | b |\r\n| --- | --- |\r\n| 1 | 2 |\r\n\r\n- [ ] offen\r\n- [x] fertig\r\n",
    );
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
});
