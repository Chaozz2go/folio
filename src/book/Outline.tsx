import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";

interface Heading {
  level: number;
  text: string;
  pos: number;
}

const STORE_KEY = "folio.outline.collapsed";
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

/** The headings of the page beside it: click to jump, the current section is highlighted. */
export function Outline({ editor, embedded = false }: { editor: Editor; embedded?: boolean }) {
  const headings = useEditorState({ editor, selector: ({ editor: e }) => headingsOf(e) }) ?? [];
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(STORE_KEY) === "1");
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

  if (embedded) {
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
                  headingElement(editor, h.pos)?.scrollIntoView({ block: "start", behavior: "smooth" });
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

  if (headings.length < 2) return null;

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem(STORE_KEY, next ? "1" : "0");
  }

  if (collapsed) {
    return (
      <nav className="page-outline collapsed" aria-label="Gliederung">
        <button type="button" className="outline-toggle" aria-label="Gliederung ausklappen" title="Gliederung" onClick={toggle}>
          ☰
        </button>
      </nav>
    );
  }

  return (
    <nav className="page-outline" aria-label="Gliederung">
      <div className="outline-head">
        <span>Gliederung</span>
        <button type="button" className="outline-toggle" aria-label="Gliederung einklappen" title="Einklappen" onClick={toggle}>
          »
        </button>
      </div>
      <ul>
        {headings.map((h, i) => (
          <li key={`${h.pos}-${h.text}`}>
            <button
              type="button"
              data-level={h.level}
              title={h.text}
              className={i === active ? "on" : undefined}
              style={{ paddingLeft: `${0.5 + (h.level - 1) * 0.85}rem` }}
              onClick={() => {
                headingElement(editor, h.pos)?.scrollIntoView({ block: "start", behavior: "smooth" });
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
