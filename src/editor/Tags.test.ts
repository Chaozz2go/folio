import { afterEach, describe, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Tags } from "./Tags";

let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
});

const make = (html: string, editable = false) => {
  editor = new Editor({ extensions: [StarterKit, Tags], content: html, editable });
  return editor;
};

describe("Schlagwörter in the editor", () => {
  it("marks tags in text, not in code, links or numbers", () => {
    const e = make(
      "<p>Einwahl #VPN und #netz/außen- ok, Ticket #12, https://x.de/#teil</p><pre><code>#nein</code></pre><p><code>#auch-nicht</code></p>",
    );
    const chips = [...e.view.dom.querySelectorAll(".md-tag")];
    expect(chips.map((c) => [c.textContent, c.getAttribute("data-tag")])).toEqual([
      ["#VPN", "vpn"],
      ["#netz/außen", "netz/außen"],
    ]);
  });

  it("opens the search for a clicked tag while reading", () => {
    const e = make("<p>Siehe #drucker</p>");
    const seen = vi.fn();
    window.addEventListener("buchapp:open-search", seen);
    const tag = e.view.dom.querySelector(".md-tag") as HTMLElement;
    const pos = e.view.posAtDOM(tag, 0);
    e.view.someProp("handleClick", (f) => f(e.view, pos, { target: tag, ctrlKey: false, metaKey: false } as unknown as MouseEvent));
    window.removeEventListener("buchapp:open-search", seen);
    expect((seen.mock.calls[0][0] as CustomEvent).detail).toEqual({ query: "#drucker" });
  });
});
