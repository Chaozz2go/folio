import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { Copy, MessageSquarePlus } from "lucide-react";
import { addComment } from "../api/shelf";
import "./comments.css";

/** Fired on the window after a comment was added outside the comments panel (detail: page id). */
export const COMMENTS_CHANGED = "folio:comments-changed";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The marked text of the editor, as the passage of a comment. */
function marked(editor: Editor): string {
  const { from, to } = editor.state.selection;
  if (from === to) return "";
  return editor.state.doc.textBetween(from, to, " ", " ").replace(/\s+/g, " ").trim().slice(0, 300);
}

/**
 * Right-click on marked text: "Kommentieren" opens a small box right there; Ctrl+Enter or
 * "Speichern" adds the comment for that passage. Without marked text the usual menu stays.
 */
export function QuickComment({ editor, pageId, onError }: { editor: Editor | null; pageId: string; onError(msg: string): void }) {
  const [menu, setMenu] = useState<{ x: number; y: number; quote: string } | null>(null);
  const [box, setBox] = useState<{ x: number; y: number; quote: string } | null>(null);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const dom = editor.view.dom;
    const onContext = (e: MouseEvent) => {
      // Only on text that is marked right now, and only when the click is on it: otherwise
      // (a link, a picture, a misspelled word) the usual menu with its own entries stays.
      const sel = window.getSelection();
      const target = e.target instanceof Node ? e.target : null;
      if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !dom.contains(sel.anchorNode)) return;
      if (target && !sel.getRangeAt(0).intersectsNode(target)) return;
      const quote = marked(editor);
      if (!quote) return;
      e.preventDefault();
      setMenu({ x: e.clientX, y: e.clientY, quote });
    };
    dom.addEventListener("contextmenu", onContext);
    return () => dom.removeEventListener("contextmenu", onContext);
  }, [editor]);

  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [menu]);

  // Another page: nothing half-written stays open.
  useEffect(() => {
    setMenu(null);
    setBox(null);
    setText("");
  }, [pageId]);

  const save = async () => {
    if (!box || !text.trim() || saving) return;
    setSaving(true);
    try {
      await addComment(pageId, box.quote, text.trim());
      window.dispatchEvent(new CustomEvent(COMMENTS_CHANGED, { detail: pageId }));
      setBox(null);
      setText("");
    } catch (e) {
      onError(`Kommentar nicht gespeichert: ${errText(e)}`);
    } finally {
      setSaving(false);
    }
  };

  // Keep the box inside the window.
  const place = (p: { x: number; y: number }, w: number, h: number) => ({
    left: Math.max(8, Math.min(p.x, window.innerWidth - w - 8)),
    top: Math.max(8, Math.min(p.y, window.innerHeight - h - 8)),
  });

  return (
    <>
      {menu && (
        <div ref={menuRef} className="quick-comment-menu" role="menu" style={place(menu, 190, 84)}>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setBox(menu);
              setMenu(null);
            }}
          >
            <MessageSquarePlus size={14} />
            Kommentieren
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              document.execCommand("copy");
              setMenu(null);
            }}
          >
            <Copy size={14} />
            Kopieren
          </button>
        </div>
      )}
      {box && (
        <div className="quick-comment" role="dialog" aria-label="Kommentar zur Stelle" style={place(box, 320, 190)}>
          <blockquote>{box.quote}</blockquote>
          <textarea
            autoFocus
            rows={3}
            aria-label="Kommentar"
            placeholder="Kommentar … (Strg+Enter speichert)"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setBox(null);
              else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void save();
            }}
          />
          <div className="quick-comment-actions">
            <button type="button" onClick={() => setBox(null)}>
              Abbrechen
            </button>
            <button type="button" className="btn-primary" disabled={!text.trim() || saving} onClick={() => void save()}>
              Speichern
            </button>
          </div>
        </div>
      )}
    </>
  );
}
