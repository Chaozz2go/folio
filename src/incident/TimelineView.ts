import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { HIDDEN, IMPORTANT, LOGBOOK, TIMELINE, entryHead, parseEntry, type Entry } from "./incident";

/**
 * Draws the list below a "Zeitlinie" heading as a timeline: a line with a coloured
 * dot per entry (by its kind), important entries stand out, hidden ones are dimmed.
 * While editing, two small buttons per entry mark it important or hide it from the
 * report. The Markdown stays a plain list.
 */
export const timelineKey = new PluginKey<DecorationSet>("incidentTimeline");

interface Found {
  /** Position of the list item. */
  itemPos: number;
  /** Position where the item's first paragraph starts (inside it). */
  textStart: number;
  /** Document position of every character of the paragraph's text. */
  at: number[];
  entry: Entry;
}

/** The timeline list (if any) and its parsed entries. */
export function findTimeline(doc: PMNode): { listPos: number; list: PMNode; entries: Found[]; logbook: boolean } | null {
  let afterHeading = false;
  let logbook = false;
  let result: { listPos: number; list: PMNode; entries: Found[]; logbook: boolean } | null = null;
  doc.forEach((node, offset) => {
    if (result) return;
    if (node.type.name === "heading") {
      // An incident's "Zeitlinie", or a server's "Logbuch" (a "## …"; the page's title may read the same).
      const title = (node.attrs.level ?? 2) >= 2 ? node.textContent.trim().toLowerCase() : "";
      afterHeading = title === TIMELINE.toLowerCase() || title === LOGBOOK.toLowerCase();
      logbook = title === LOGBOOK.toLowerCase();
      return;
    }
    if (!afterHeading || node.type.name !== "bulletList") return;
    const entries: Found[] = [];
    node.forEach((item, itemOffset) => {
      const itemPos = offset + 1 + itemOffset;
      const para = item.firstChild;
      if (!para || !para.isTextblock) return;
      const textStart = itemPos + 2;
      let text = "";
      const at: number[] = [];
      para.forEach((child, childOffset) => {
        if (!child.isText || !child.text) return;
        for (let i = 0; i < child.text.length; i++) at.push(textStart + childOffset + i);
        text += child.text;
      });
      const entry = parseEntry(text);
      if (entry) entries.push({ itemPos, textStart, at, entry });
    });
    result = { listPos: offset, list: node, entries, logbook };
  });
  return result;
}

function button(label: string, title: string, active: boolean, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = `tl-btn${active ? " on" : ""}`;
  b.textContent = label;
  b.title = title;
  b.setAttribute("aria-label", title);
  b.setAttribute("aria-pressed", String(active));
  b.addEventListener("mousedown", (e) => e.preventDefault());
  b.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick();
  });
  return b;
}

/** Turns the "wichtig" or "ausgeblendet" mark of the entry at `itemPos` on or off. */
export function toggleEntryFlag(view: EditorView, itemPos: number, flag: typeof IMPORTANT | typeof HIDDEN): boolean {
  const found = findTimeline(view.state.doc)?.entries.find((f) => f.itemPos === itemPos);
  if (!found || found.at.length < found.entry.headTo) return false;
  const e = found.entry;
  const head = entryHead({
    ...e,
    important: flag === IMPORTANT ? !e.important : e.important,
    hidden: flag === HIDDEN ? !e.hidden : e.hidden,
  });
  const from = found.at[e.headFrom];
  const to = found.at[e.headTo - 1] + 1;
  view.dispatch(view.state.tr.replaceWith(from, to, view.state.schema.text(head)));
  return true;
}

function decorations(state: EditorState): DecorationSet {
  const tl = findTimeline(state.doc);
  if (!tl) return DecorationSet.empty;
  const decos: Decoration[] = [
    Decoration.node(tl.listPos, tl.listPos + tl.list.nodeSize, { class: "incident-timeline" }),
  ];
  for (const f of tl.entries) {
    const item = state.doc.nodeAt(f.itemPos);
    if (!item) continue;
    const e = f.entry;
    const cls = ["tl-item", `tl-${e.kind ?? "note"}`, e.important ? "tl-important" : "", e.hidden ? "tl-hidden" : ""]
      .filter(Boolean)
      .join(" ");
    decos.push(Decoration.node(f.itemPos, f.itemPos + item.nodeSize, { class: cls }));
    // The tags after the name ("· Maßnahme · wichtig") look like small labels.
    const tagsFrom = e.headFrom + e.user.length;
    if (e.headTo > tagsFrom && f.at[tagsFrom] !== undefined) {
      decos.push(Decoration.inline(f.at[tagsFrom], f.at[e.headTo - 1] + 1, { class: "tl-tags" }));
    }
    const itemPos = f.itemPos;
    // A logbook has no report: nothing to mark or hide.
    if (tl.logbook) continue;
    decos.push(
      Decoration.widget(
        f.textStart + (item.firstChild?.content.size ?? 0),
        (view) => {
          const box = document.createElement("span");
          box.className = "tl-actions";
          box.contentEditable = "false";
          box.append(
            button("★", e.important ? "Nicht mehr als wichtig markieren" : "Als wichtig markieren", e.important, () =>
              toggleEntryFlag(view, itemPos, IMPORTANT),
            ),
            button("⊘", e.hidden ? "Wieder im Bericht zeigen" : "Im Bericht ausblenden", e.hidden, () =>
              toggleEntryFlag(view, itemPos, HIDDEN),
            ),
          );
          return box;
        },
        { side: 1, ignoreSelection: true, key: `tl-${itemPos}-${e.important}-${e.hidden}` },
      ),
    );
  }
  return DecorationSet.create(state.doc, decos);
}

export const TimelineView = Extension.create({
  name: "incidentTimeline",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: timelineKey,
        state: {
          init: (_, state) => decorations(state),
          apply: (tr, old, _prev, state) => (tr.docChanged ? decorations(state) : old),
        },
        props: {
          decorations: (state) => timelineKey.getState(state),
        },
      }),
    ];
  },
});
