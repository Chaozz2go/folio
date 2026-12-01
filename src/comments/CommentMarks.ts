import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { findMatches } from "../editor/FindReplace";

/** The passages with an open comment, marked in the text; a click opens the comment. */
export interface CommentMarksState {
  marks: { id: string; quote: string }[];
  active: string | null;
}

export const commentMarksKey = new PluginKey<CommentMarksState>("commentMarks");
/** Fired with the comment id when its passage is clicked. */
export const COMMENT_CLICKED = "folio:comment";

function decorations(doc: Parameters<typeof findMatches>[0], state: CommentMarksState): DecorationSet {
  const decos: Decoration[] = [];
  for (const m of state.marks) {
    if (!m.quote) continue;
    const [first] = findMatches(doc, m.quote, true);
    if (!first) continue;
    decos.push(
      Decoration.inline(first.from, first.to, {
        class: `comment-mark${state.active === m.id ? " active" : ""}`,
        "data-comment": m.id,
      }),
    );
  }
  return DecorationSet.create(doc, decos);
}

export const CommentMarks = Extension.create({
  name: "commentMarks",
  addProseMirrorPlugins() {
    return [
      new Plugin<CommentMarksState>({
        key: commentMarksKey,
        state: {
          init: () => ({ marks: [], active: null }),
          apply: (tr, old) => (tr.getMeta(commentMarksKey) as CommentMarksState | undefined) ?? old,
        },
        props: {
          decorations: (state) => decorations(state.doc, commentMarksKey.getState(state)!),
          handleDOMEvents: {
            click: (_view, event) => {
              const el = (event.target as HTMLElement | null)?.closest?.("[data-comment]");
              const id = el?.getAttribute("data-comment");
              if (id) window.dispatchEvent(new CustomEvent(COMMENT_CLICKED, { detail: id }));
              return false;
            },
          },
        },
      }),
    ];
  },
});
