import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { scrollBehavior } from "../ui/motion";

interface Heading {
  level: number;
  text: string;
  pos: number;
}

/** A heading counts as "current" once it is this close to the top of the page area. */
const ACTIVE_OFFSET = 80;

function headingsOf(editor: Editor): Heading[] {
  const out: Heading[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "heading") {
      out.push({ level: Number(node.attrs.level) || 1, text: node.textContent.trim(), pos });
      return false;
    }
    return true;
  });
  return out.filter((h) => h.text.length > 0);
}

function headingElement(editor: Editor, pos: number): HTMLElement | null {
  const dom = editor.view.nodeDOM(pos);
  return dom instanceof HTMLElement ? dom : null;
}

/** Stays the same object, so an empty page does not restart the scroll watch on every render. */
const NO_HEADINGS: ReturnType<typeof headingsOf> = [];

/** The headings of the page in the side panel: click to jump, the current section is highlighted. */
export function Outline({ editor }: { editor: Editor }) {
  const headings = useEditorState({ editor, selector: ({ editor: e }) => headingsOf(e) }) ?? NO_HEADINGS;
  const [active, setActive] = useState(0);

  // Highlight the section in view while the page scrolls.
  useEffect(() => {
    const scroller = editor.view.dom.closest(".paper-bg");
    if (!scroller || headings.length < 2) return;
    const update = () => {
      const top = scroller.getBoundingClientRect().top + ACTIVE_OFFSET;
      let current = 0;
      headings.forEach((h, i) => {
        const el = headingElement(editor, h.pos);
        if (el && el.getBoundingClientRect().top <= top) current = i;
      });
      setActive(current);
    };
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    return () => scroller.removeEventListener("scroll", update);
  }, [editor, headings]);

  if (headings.length === 0) return <p className="panel-empty">Keine Überschriften auf dieser Seite.</p>;
  return (
    <nav className="outline-tree" aria-label="Gliederung">
      <ul>
        {headings.map((h, i) => (
          <li key={`${h.pos}-${h.text}`} data-level={h.level} style={{ ["--level" as string]: h.level - 1 }}>
            <button
              type="button"
              title={h.text}
              className={i === active ? "on" : undefined}
              onClick={() => {
                headingElement(editor, h.pos)?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
                setActive(i);
              }}
            >
              {h.text}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
