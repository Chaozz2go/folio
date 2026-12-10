import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import * as shelfApi from "../api/shelf";
import type { Comment } from "../api/types";
import { createExtensions } from "../editor/extensions";
import { parseMarkdown } from "../editor/markdown";
import { COMMENT_CLICKED, CommentMarks } from "./CommentMarks";
import { CommentsPanel } from "./CommentsPanel";

vi.mock("../api/shelf", () => ({
  listComments: vi.fn(),
  addComment: vi.fn(),
  resolveComment: vi.fn(),
  deleteComment: vi.fn(),
}));
const api = vi.mocked(shelfApi);
const P = "B/01 K/01 Netz.md";

const c = (id: string, extra: Partial<Comment> = {}): Comment => ({
  id,
  quote: "",
  text: `Text ${id}`,
  user: "Anna",
  at: Date.now() - 60_000,
  resolved: false,
  ...extra,
});

describe("CommentsPanel", () => {
  let editor: Editor;
  beforeEach(() => {
    vi.resetAllMocks();
    editor = new Editor({
      extensions: [...createExtensions({ resolveImage: (s) => s }), CommentMarks],
      content: parseMarkdown("# Netz\n\nDer Router steht im Keller.\n"),
    });
  });
  afterEach(() => {
    cleanup();
    editor.destroy();
  });

  const show = async (extra: Partial<Parameters<typeof CommentsPanel>[0]> = {}) => {
    const props = { pageId: P, editor, userName: "Chris", onChanged: vi.fn(), onError: vi.fn(), ...extra };
    render(<CommentsPanel {...props} />);
    await act(async () => {});
    return props;
  };

  it("marks commented passages in the text; a click reports the comment", async () => {
    api.listComments.mockResolvedValue([c("1", { quote: "Router steht" }), c("2", { quote: "Keller", resolved: true })]);
    await show();
    const marks = editor.view.dom.querySelectorAll(".comment-mark");
    expect(marks).toHaveLength(1);
    expect(marks[0].textContent).toBe("Router steht");
    const onClick = vi.fn();
    window.addEventListener(COMMENT_CLICKED, onClick);
    fireEvent.click(marks[0]);
    window.removeEventListener(COMMENT_CLICKED, onClick);
    expect((onClick.mock.calls[0][0] as CustomEvent).detail).toBe("1");
  });

  it("comments on the selected passage", async () => {
    api.listComments.mockResolvedValue([]);
    api.addComment.mockResolvedValue(c("3"));
    const p = await show();
    act(() => {
      editor.commands.setTextSelection({ from: 11, to: 23 });
    });
    expect(screen.getByText(/Zu „Router steht“/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Neuer Kommentar"), { target: { value: "Stimmt das noch?" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Kommentieren/ }));
    });
    expect(api.addComment).toHaveBeenCalledWith(P, "Router steht", "Stimmt das noch?");
    expect(p.onChanged).toHaveBeenCalled();
  });

  it("answers, marks done, reopens and deletes only own comments", async () => {
    api.listComments.mockResolvedValue([
      c("1", { quote: "Router" }),
      c("2", { parent: "1", user: "Chris", text: "Ja, seit Mai." }),
      c("3", { resolved: true, resolvedBy: "Tom", text: "Alt" }),
    ]);
    api.addComment.mockResolvedValue(c("4"));
    api.resolveComment.mockResolvedValue(c("1", { resolved: true }));
    api.deleteComment.mockResolvedValue(undefined);
    await show();
    const first = screen.getByText("Text 1").closest("article")!;
    expect(within(first).getByText("Ja, seit Mai.")).toBeInTheDocument();
    // Anna's comment: no delete; Chris's answer: delete
    expect(within(first).queryByRole("button", { name: "Kommentar löschen" })).toBeNull();
    fireEvent.click(within(first).getByRole("button", { name: "Antwort löschen" }));
    expect(api.deleteComment).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog", { name: "Antwort löschen" })).getByRole("button", { name: "Löschen" }));
    });
    expect(api.deleteComment).toHaveBeenCalledWith(P, "2");
    fireEvent.click(within(first).getByRole("button", { name: /Antworten/ }));
    fireEvent.change(within(first).getByLabelText("Antwort"), { target: { value: "Danke" } });
    await act(async () => {
      fireEvent.click(within(first).getByRole("button", { name: "Antworten" }));
    });
    expect(api.addComment).toHaveBeenCalledWith(P, "", "Danke", "1");
    await act(async () => {
      fireEvent.click(within(first).getByRole("button", { name: /Erledigt/ }));
    });
    expect(api.resolveComment).toHaveBeenCalledWith(P, "1", true);
    // done ones are folded away
    expect(screen.queryByText("Alt")).toBeNull();
    fireEvent.click(screen.getByText("1 erledigte zeigen"));
    expect(screen.getByText("Erledigt von Tom")).toBeInTheDocument();
  });
});

describe("CommentsPanel on a PDF", () => {
  const PDF = "A/01 Akte/01 Antrag.pdf";
  beforeEach(() => {
    vi.resetAllMocks();
    api.listComments.mockResolvedValue([]);
  });
  afterEach(cleanup);

  it("comments on the place marked in the PDF", async () => {
    const area = { page: 1, rects: [[0.1, 0.2, 0.3, 0.05]] as [number, number, number, number][] };
    api.addComment.mockResolvedValue(c("n"));
    const saved: string[] = [];
    const heard = (e: Event) => saved.push((e as CustomEvent<string>).detail);
    window.addEventListener("folio:comments-saved", heard);
    render(<CommentsPanel pageId={PDF} editor={null} userName="Chris" pendingMark={{ quote: "", area, n: 1 }} onError={vi.fn()} />);
    await act(async () => {});
    expect(screen.getByText("Zum markierten Bereich auf Seite 2")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Neuer Kommentar" })).toHaveFocus();
    fireEvent.change(screen.getByRole("textbox", { name: "Neuer Kommentar" }), { target: { value: "Unterschrift fehlt" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Kommentieren" })));
    expect(api.addComment).toHaveBeenCalledWith(PDF, "", "Unterschrift fehlt", null, area);
    expect(saved).toContain(PDF);
    window.removeEventListener("folio:comments-saved", heard);
  });

  it("takes marked text as the passage, and shows a comment's place on request", async () => {
    const area = { page: 0, rects: [[0.1, 0.1, 0.2, 0.02]] as [number, number, number, number][] };
    api.listComments.mockResolvedValue([
      c("a", { quote: "Einkommen 2025", area }),
      c("b", { area: { page: 2, rects: [[0, 0, 0.5, 0.5]] } }),
    ]);
    const asked: unknown[] = [];
    const heard = (e: Event) => asked.push((e as CustomEvent).detail);
    window.addEventListener("folio:pdf-show", heard);
    render(
      <CommentsPanel
        pageId={PDF}
        editor={null}
        userName="Chris"
        pendingMark={{ quote: "Datum der Antragstellung", area, n: 1 }}
        onError={vi.fn()}
      />,
    );
    await act(async () => {});
    expect(screen.getByText("Zu „Datum der Antragstellung“")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "„Einkommen 2025“" }));
    fireEvent.click(screen.getByRole("button", { name: "Markierter Bereich auf Seite 3" }));
    expect(asked).toEqual([
      { pageId: PDF, area },
      { pageId: PDF, area: { page: 2, rects: [[0, 0, 0.5, 0.5]] } },
    ]);
    window.removeEventListener("folio:pdf-show", heard);
  });
});
