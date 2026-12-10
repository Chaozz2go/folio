import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

const key = new PluginKey<DecorationSet>("tags");

/** `#vpn` after a space or at the start (as the backend reads Schlagwörter): group 2 is the tag. */
export const TAG = /(^|\s)#(\p{L}[\p{L}\p{N}_\-/]*)/gu;

/** The tag without trailing `-`, `_` or `/`, lower case (as the backend keeps it). */
export const cleanTag = (raw: string) => raw.replace(/[-_/]+$/, "").toLowerCase();

/** Opens the search with the pages of a Schlagwort. */
export function searchTag(tag: string) {
  window.dispatchEvent(new CustomEvent("buchapp:open-search", { detail: { query: `#${tag}` } }));
}

function decorate(doc: PMNode): DecorationSet {
  const found: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.spec.code) return false;
    if (!node.isText || !node.text || node.marks.some((m) => m.type.spec.code)) return true;
    for (const m of node.text.matchAll(TAG)) {
      const tag = cleanTag(m[2]);
      if (!tag) continue;
      const from = pos + m.index + m[1].length;
      const to = from + 1 + tag.length;
      found.push(Decoration.inline(from, to, { class: "md-tag", "data-tag": tag, title: `Alle Seiten mit #${tag}` }));
    }
    return false;
  });
  return DecorationSet.create(doc, found);
}

/**
 * Schlagwörter (`#vpn`) stand out in the text. A click while reading (Ctrl+click while
 * writing) shows every page with the same tag.
 */
export const Tags = Extension.create({
  name: "tags",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_, state) => decorate(state.doc),
          apply: (tr, set) => (tr.docChanged ? decorate(tr.doc) : set),
        },
        props: {
          decorations: (state) => key.getState(state),
          handleClick: (view, _pos, event) => {
            const el = (event.target as HTMLElement | null)?.closest?.(".md-tag");
            const tag = el?.getAttribute("data-tag");
            if (!tag || (view.editable && !(event.ctrlKey || event.metaKey))) return false;
            searchTag(tag);
            return true;
          },
        },
      }),
    ];
  },
});
