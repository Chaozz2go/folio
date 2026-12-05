import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { EditorView } from "@tiptap/pm/view";

const key = new PluginKey<DecorationSet>("jumpFlash");

/**
 * The line a click led to (a task, a log entry, a search hit) lights up for a moment. A
 * decoration, not a class set by hand: ProseMirror would take a foreign class away again.
 */
export const JumpFlash = Extension.create({
  name: "jumpFlash",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            const meta = tr.getMeta(key) as { from: number; to: number } | null | undefined;
            if (meta === null) return DecorationSet.empty;
            if (meta) return DecorationSet.create(tr.doc, [Decoration.node(meta.from, meta.to, { class: "jump-flash" })]);
            return set.map(tr.mapping, tr.doc);
          },
        },
        props: { decorations: (state) => key.getState(state) },
      }),
    ];
  },
});

/** Lights up the block (list item, paragraph, heading …) around `pos` for two seconds. */
export function flashAt(view: EditorView, pos: number) {
  const $pos = view.state.doc.resolve(pos);
  // The innermost list item, else the textblock itself.
  let depth = $pos.depth;
  for (let d = $pos.depth; d > 0; d--) {
    if (/listItem|taskItem/i.test($pos.node(d).type.name)) {
      depth = d;
      break;
    }
  }
  if (depth < 1) return;
  const from = $pos.before(depth);
  const to = from + $pos.node(depth).nodeSize;
  view.dispatch(view.state.tr.setMeta(key, { from, to }).setMeta("addToHistory", false));
  setTimeout(() => {
    if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(key, null).setMeta("addToHistory", false));
  }, 2000);
}
