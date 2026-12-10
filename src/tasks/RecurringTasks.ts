import { Extension, type Editor } from "@tiptap/core";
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
  /**
   * A server's maintenance (a task under "## Wartung" on a logbook page) ticked off here: the
   * next turn has taken its place; this notes it in the logbook. Without it, no such section.
   */
  onMaintenanceDone?: (editor: Editor, line: string) => void;
  /** The page is a server's (its "Wartung" counts); asked when a task is ticked off. */
  maintenance: () => boolean;
}>({
  name: "recurringTasks",
  addOptions() {
    return { keepTicked: () => false, onTaskRemoved: undefined, onMaintenanceDone: undefined, maintenance: () => false };
  },
  addProseMirrorPlugins() {
    const editor = this.editor;
    const keepTicked = this.options.keepTicked;
    const onTaskRemoved = this.options.onTaskRemoved;
    const onMaintenanceDone = this.options.onMaintenanceDone;
    const maintenance = this.options.maintenance;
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
            const nextItem =
              next && !(following?.type.name === "taskItem" && lineOf(following) === next)
                ? schema.nodes.taskItem.create({ checked: false }, schema.nodes.paragraph.create(null, schema.text(next)))
                : null;
            if (onMaintenanceDone && maintenance() && node.childCount === 1 && inSection(newState.doc, pos, MAINTENANCE)) {
              // The plan stays short: the next turn in its place (or gone), the logbook says it was done.
              if (nextItem) tr.replaceWith(pos, end, nextItem);
              else tr.delete(pos, end);
              queueMicrotask(() => onMaintenanceDone(editor, line));
              continue;
            }
            // A task for someone goes, unless it has subtasks of its own.
            if (!keepTicked() && hasMention(textOutsideCode(node)) && node.childCount === 1) {
              if (nextItem) tr.replaceWith(pos, end, nextItem);
              else tr.delete(pos, end);
              if (!next && onTaskRemoved) {
                // For "Erledigt" in Meine Aufgaben, so it can come back: the line as the file has it.
                const found = fileLines(editor, oldState.doc, before[i].pos, old);
                const cb = onTaskRemoved;
                if (found) queueMicrotask(() => cb(found.line, found.before));
              }
            } else if (nextItem) tr.insert(end, nextItem);
          }
          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
});

/** The section of a server's page with its recurring maintenance. */
const MAINTENANCE = "Wartung";

/** The item at `pos` is in a list of its own right below the heading `title` (level 2). */
function inSection(doc: PmNode, pos: number, title: string): boolean {
  const $pos = doc.resolve(pos);
  if ($pos.depth !== 1) return false;
  for (let i = $pos.index(0) - 1; i >= 0; i--) {
    const block = doc.child(i);
    if (block.type.name !== "heading") continue;
    return block.attrs.level === 2 && block.textContent.trim().toLowerCase() === title.toLowerCase();
  }
  return false;
}

type Md = { serialize(doc: unknown): string };
/**
 * The task item at `pos` (still open) as its line in the file, with its indentation, and the
 * nearest line above it that says something; null without a Markdown serializer.
 */
function fileLines(editor: { markdown?: unknown }, doc: PmNode, pos: number, item: PmNode): { line: string; before: string | null } | null {
  const md = editor.markdown as Md | undefined;
  if (!md?.serialize) return null;
  const write = (content: unknown[]) => md.serialize({ type: "doc", content });
  const open = { ...item.toJSON(), attrs: { ...item.attrs, checked: false } };
  const own = write([{ type: "taskList", content: [open] }])
    .split("\n")[0]
    .trim();
  const $pos = doc.resolve(pos);
  const top = $pos.node(1);
  const lines = write([top.toJSON()]).split("\n");
  // The item's line in its block, the open one (it was open there before the tick).
  const at = lines.findIndex((l) => l.trim() === own);
  const line = at >= 0 ? lines[at] : own;
  let before: string | null = null;
  for (let j = at - 1; j >= 0 && before === null; j--) if (lines[j].trim()) before = lines[j];
  if (before === null) {
    // The first line of its block: the end of the block above.
    const index = $pos.index(0);
    if (index > 0) {
      const above = write([doc.child(index - 1).toJSON()])
        .split("\n")
        .filter((l) => l.trim());
      before = above.length ? above[above.length - 1] : null;
    }
  }
  return { line, before };
}
