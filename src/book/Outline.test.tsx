import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import { createExtensions } from "../editor/extensions";
import { parseMarkdown } from "../editor/markdown";
import { Outline } from "./Outline";

let editors: Editor[] = [];
function editorWith(md: string) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const ed = new Editor({
    element: el,
    extensions: createExtensions({ resolveImage: (s) => s }),
    content: parseMarkdown(md),
  });
  editors.push(ed);
  return ed;
}

const MD = "# Lektorat\n\nText\n\n## 1. Kurzfazit\n\nMehr\n\n### 1.1 Details\n\nEnde\n";

describe("Outline", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    cleanup();
    editors.forEach((e) => e.destroy());
    editors = [];
  });

  it("lists the headings by level and scrolls to one on click", () => {
    const ed = editorWith(MD);
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    render(<Outline editor={ed} />);
    const items = screen.getAllByRole("button", { name: /Lektorat|Kurzfazit|Details/ });
    expect(items.map((b) => [b.textContent, b.closest("li")!.dataset.level])).toEqual([
      ["Lektorat", "1"],
      ["1. Kurzfazit", "2"],
      ["1.1 Details", "3"],
    ]);
    fireEvent.click(items[1]);
    expect(scrolled).toHaveLength(1);
    expect(scrolled[0].textContent).toBe("1. Kurzfazit");
  });

  it("follows edits", () => {
    const ed = editorWith(MD);
    render(<Outline editor={ed} />);
    act(() => {
      ed.chain()
        .focus("end")
        .insertContent({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "2. Neu" }] })
        .run();
    });
    expect(screen.getByRole("button", { name: "2. Neu" })).toBeInTheDocument();
  });

  it("shows a single heading, and a note when there is none", () => {
    render(<Outline editor={editorWith("# Nur eine\n\nText\n")} />);
    expect(screen.getByRole("button", { name: "Nur eine" })).toBeInTheDocument();
    cleanup();
    render(<Outline editor={editorWith("Nur Text\n")} />);
    expect(screen.getByText("Keine Überschriften auf dieser Seite.")).toBeInTheDocument();
  });
});
