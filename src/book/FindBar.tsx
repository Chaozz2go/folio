import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { CaseSensitive, ChevronDown, ChevronUp, Replace, X } from "lucide-react";
import { findKey } from "../editor/FindReplace";

interface Props {
  editor: Editor;
  /** Show the replace row (only while editing). */
  replace: boolean;
  /** Replacing is possible (edit mode); while reading only searching. */
  canReplace: boolean;
  onToggleReplace(): void;
  onClose(): void;
  /** Bumped by Ctrl+F while open: focus and select the search text again. */
  focusToken: number;
}

/** Search in the open page (Ctrl+F), and replace (Ctrl+H) while editing. */
export function FindBar({ editor, replace, canReplace, onToggleReplace, onClose, focusToken }: Props) {
  const [query, setQuery] = useState(() => {
    // Selected text is the natural thing to look for.
    const { from, to, empty } = editor.state.selection;
    const sel = empty ? "" : editor.state.doc.textBetween(from, to, " ");
    return sel.length < 80 && !sel.includes("\n") ? sel : "";
  });
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [replacement, setReplacement] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const found = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const s = findKey.getState(e.state);
      return { count: s?.matches.length ?? 0, current: s?.current ?? -1 };
    },
  });

  useEffect(() => {
    editor.commands.setFindQuery(query, caseSensitive);
  }, [editor, query, caseSensitive]);

  // Closing clears the marks.
  useEffect(() => () => void (!editor.isDestroyed && editor.commands.setFindQuery("")), [editor]);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focusToken]);

  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      editor.commands.focus();
    } else if (e.key === "Enter" && (e.target as HTMLElement).dataset.role === "find") {
      e.preventDefault();
      if (e.shiftKey) editor.commands.findPrevious();
      else editor.commands.findNext();
    } else if (e.key === "Enter" && (e.target as HTMLElement).dataset.role === "replace") {
      e.preventDefault();
      editor.commands.replaceCurrent(replacement);
    }
  };

  const counter = query ? (found.count ? `${found.current + 1} / ${found.count}` : "Keine Treffer") : "";
  const showReplace = replace && canReplace;

  return (
    <div className="find-bar" role="search" aria-label="Auf der Seite suchen" onKeyDown={keys}>
      <div className="find-row">
        {canReplace && (
          <button
            type="button"
            className="icon-btn"
            aria-label={showReplace ? "Ersetzen ausblenden" : "Ersetzen einblenden"}
            aria-expanded={showReplace}
            title="Ersetzen (Strg+H)"
            onClick={onToggleReplace}
          >
            <Replace size={15} />
          </button>
        )}
        <input
          ref={input}
          data-role="find"
          aria-label="Suchen"
          placeholder="Auf dieser Seite suchen"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span className={`find-count${query && !found.count ? " none" : ""}`} role="status">
          {counter}
        </span>
        <button
          type="button"
          className="icon-btn"
          aria-label="Groß-/Kleinschreibung beachten"
          aria-pressed={caseSensitive}
          title="Groß-/Kleinschreibung beachten"
          onClick={() => setCaseSensitive((c) => !c)}
        >
          <CaseSensitive size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Vorheriger Treffer"
          title="Vorheriger (Umschalt+Enter)"
          disabled={!found.count}
          onClick={() => editor.commands.findPrevious()}
        >
          <ChevronUp size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Nächster Treffer"
          title="Nächster (Enter)"
          disabled={!found.count}
          onClick={() => editor.commands.findNext()}
        >
          <ChevronDown size={16} />
        </button>
        <button type="button" className="icon-btn" aria-label="Suche schließen" title="Schließen (Esc)" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      {showReplace && (
        <div className="find-row">
          <span className="find-spacer" />
          <input
            data-role="replace"
            aria-label="Ersetzen durch"
            placeholder="Ersetzen durch"
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
          />
          <button
            type="button"
            className="find-text-btn"
            disabled={!found.count}
            onClick={() => editor.commands.replaceCurrent(replacement)}
          >
            Ersetzen
          </button>
          <button type="button" className="find-text-btn" disabled={!found.count} onClick={() => editor.commands.replaceAll(replacement)}>
            Alle
          </button>
        </div>
      )}
    </div>
  );
}
