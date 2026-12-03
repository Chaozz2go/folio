import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { Node as PmNode } from "@tiptap/pm/model";
import { renewed } from "./recur";

interface Item {
  node: PmNode;
  pos: number;
}

const items = (doc: PmNode): Item[] => {
  const out: Item[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "taskItem") out.push({ node, pos });
  });
  return out;
};

/** The task's own line (its first paragraph, without nested items). */
const lineOf = (item: PmNode) => item.firstChild?.textContent.trim() ?? "";

/**
 * A recurring task ticked off in the editor ("… jeden Montag bis 07.12.2026") comes back
 * right below with the next date. (Ticked off in "Meine Aufgaben", the backend does the same.)
 */
export const RecurringTasks = Extension.create({
  name: "recurringTasks",
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key: new PluginKey("recurringTasks"),
        appendTransaction(trs, oldState, newState) {
          if (!trs.some((t) => t.docChanged)) return null;
          // Only what is ticked off here: not a page loaded again from disk (someone else
          // ticked it off, and the next turn is there already) and not a page only read.
          if (!editor.isEditable || trs.some((t) => t.getMeta("addToHistory") === false || t.getMeta("preventUpdate"))) return null;
          const before = items(oldState.doc);
          const after = items(newState.doc);
          // Ticking off changes no item count; anything else is typing, pasting, …
          if (before.length !== after.length) return null;
          const tr = newState.tr;
          // From the end, so earlier positions stay valid.
          for (let i = after.length - 1; i >= 0; i--) {
            const { node, pos } = after[i];
            const old = before[i].node;
            if (!node.attrs.checked || old.attrs.checked || lineOf(node) !== lineOf(old)) continue;
            const next = renewed(lineOf(node));
            if (!next) continue;
            const end = pos + node.nodeSize;
            const following = newState.doc.resolve(end).nodeAfter;
            if (following?.type.name === "taskItem" && lineOf(following) === next) continue;
            const schema = newState.schema;
            const item = schema.nodes.taskItem.create({ checked: false }, schema.nodes.paragraph.create(null, schema.text(next)));
            tr.insert(end, item);
          }
          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
});
