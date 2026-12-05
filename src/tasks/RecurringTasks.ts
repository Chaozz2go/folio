import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PmNode } from "@tiptap/pm/model";
import { renewed, rhythmOf } from "./recur";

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

/** Names someone with @ (not a mail address like admin@firma.de, not in a link). */
export const hasMention = (text: string) =>
  /(^|[^\p{L}\p{N}._\-/])@\p{L}/u.test(
    text
      .split(/\s+/)
      .filter((w) => !w.includes("://") && !w.startsWith("www."))
      .join(" "),
  );

/** The task's own line without code (an @ in `@media` names nobody). */
const textOutsideCode = (item: PmNode) => {
  let out = "";
  item.firstChild?.descendants((n) => {
    if (n.isText && !n.marks.some((m) => m.type.name === "code")) out += n.text;
  });
  return out;
};

/** A small "🔁 jeden Montag" after each recurring task, so one sees it is understood. */
function badges(doc: PmNode): DecorationSet {
  const decos: Decoration[] = [];
  for (const { node, pos } of items(doc)) {
    const rhythm = rhythmOf(lineOf(node));
    const para = node.firstChild;
    if (!rhythm || !para || node.attrs.checked) continue;
    decos.push(
      Decoration.widget(
        pos + 2 + para.content.size,
        () => {
          const badge = document.createElement("span");
          badge.className = "task-repeat-badge";
          badge.contentEditable = "false";
          badge.title = `Kommt nach dem Abhaken wieder: ${rhythm}`;
          badge.textContent = rhythm;
          return badge;
        },
        { side: 1, key: `repeat-${pos}-${rhythm}`, ignoreSelection: true },
      ),
    );
  }
  return DecorationSet.create(doc, decos);
}

/**
 * Ticked off in the editor: a recurring task ("… jeden Montag bis 07.12.2026") comes back with
 * the next date, and a task for someone ("@Patrick …") leaves the page. (Ticked off in "Meine
 * Aufgaben", the backend does the same.)
 */
export const RecurringTasks = Extension.create<{
  keepTicked: () => boolean;
  /** A task for someone ticked off here went from the page: its line (open) and the one above. */
  onTaskRemoved?: (line: string, before: string | null) => void;
}>({
  name: "recurringTasks",
  addOptions() {
    return { keepTicked: () => false, onTaskRemoved: undefined };
  },
  addProseMirrorPlugins() {
    const editor = this.editor;
    const keepTicked = this.options.keepTicked;
    const onTaskRemoved = this.options.onTaskRemoved;
    return [
      new Plugin({
        key: new PluginKey("recurringTasks"),
        state: {
          init: (_, state) => badges(state.doc),
          apply: (tr, old) => (tr.docChanged ? badges(tr.doc) : old),
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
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
          const schema = newState.schema;
          // From the end, so earlier positions stay valid.
          for (let i = after.length - 1; i >= 0; i--) {
            const { node, pos } = after[i];
            const old = before[i].node;
            if (!node.attrs.checked || old.attrs.checked || lineOf(node) !== lineOf(old)) continue;
            const line = lineOf(node);
            const next = renewed(line);
            const end = pos + node.nodeSize;
            const following = newState.doc.resolve(end).nodeAfter;
            const nextItem = next && !(following?.type.name === "taskItem" && lineOf(following) === next)
              ? schema.nodes.taskItem.create({ checked: false }, schema.nodes.paragraph.create(null, schema.text(next)))
              : null;
            // A task for someone goes, unless it has subtasks of its own.
            if (!keepTicked() && hasMention(textOutsideCode(node)) && node.childCount === 1) {
              if (nextItem) tr.replaceWith(pos, end, nextItem);
              else tr.delete(pos, end);
              if (!next && onTaskRemoved) {
                // For "Erledigt" in Meine Aufgaben, so it can come back.
                const prev = i > 0 && after[i - 1].pos + after[i - 1].node.nodeSize === pos ? after[i - 1].node : null;
                const mark = (n: typeof node) => `- [${n.attrs.checked ? "x" : " "}] ${lineOf(n)}`;
                const cb = onTaskRemoved;
                const lineText = `- [ ] ${line}`;
                const above = prev ? mark(prev) : null;
                queueMicrotask(() => cb(lineText, above));
              }
            } else if (nextItem) tr.insert(end, nextItem);
          }
          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
});
