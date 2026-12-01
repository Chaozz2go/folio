import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export interface Match {
  from: number;
  to: number;
}

export interface FindState {
  query: string;
  caseSensitive: boolean;
  matches: Match[];
  /** Index of the current match, -1 without matches. */
  current: number;
}

export const findKey = new PluginKey<FindState>("findReplace");

const EMPTY: FindState = { query: "", caseSensitive: false, matches: [], current: -1 };

/** Every occurrence of `query` in the text of `doc` (within a paragraph, heading, cell …). */
export function findMatches(doc: PMNode, query: string, caseSensitive = false): Match[] {
  if (!query) return [];
  const needle = caseSensitive ? query : query.toLocaleLowerCase("de");
  const out: Match[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // The block's text with the document position of every character.
    let text = "";
    const at: number[] = [];
    node.forEach((child, offset) => {
      if (!child.isText || !child.text) return;
      for (let i = 0; i < child.text.length; i++) at.push(pos + 1 + offset + i);
      text += child.text;
    });
    const hay = caseSensitive ? text : text.toLocaleLowerCase("de");
    let i = hay.indexOf(needle);
    while (i !== -1) {
      out.push({ from: at[i], to: at[i + needle.length - 1] + 1 });
      i = hay.indexOf(needle, i + needle.length);
    }
    return false;
  });
  return out;
}

type Meta = { query?: string; caseSensitive?: boolean; current?: number };

const getState = (state: EditorState) => findKey.getState(state) ?? EMPTY;

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    findReplace: {
      /** Searches the page for `query` (empty clears); the first match after the cursor becomes current. */
      setFindQuery: (query: string, caseSensitive?: boolean) => ReturnType;
      findNext: () => ReturnType;
      findPrevious: () => ReturnType;
      /** Replaces the current match and moves on to the next one. */
      replaceCurrent: (text: string) => ReturnType;
      /** Replaces every match; one step for Undo. */
      replaceAll: (text: string) => ReturnType;
    };
  }
}

/** Selects the current match and scrolls it into view. */
function reveal(tr: Transaction, m: Match | undefined) {
  if (!m) return tr;
  return tr.setSelection(TextSelection.create(tr.doc, m.from, m.to)).scrollIntoView();
}

/** Find (and replace) on the page: all matches highlighted, the current one stronger. */
export const FindReplace = Extension.create({
  name: "findReplace",

  addCommands() {
    const go = (step: 1 | -1) =>
      ({ state, tr, dispatch }: { state: EditorState; tr: Transaction; dispatch?: (tr: Transaction) => void }) => {
        const s = getState(state);
        if (s.matches.length === 0) return false;
        const current = (s.current + step + s.matches.length) % s.matches.length;
        if (dispatch) dispatch(reveal(tr.setMeta(findKey, { current } satisfies Meta), s.matches[current]));
        return true;
      };
    return {
      setFindQuery:
        (query, caseSensitive = false) =>
        ({ state, tr, dispatch }) => {
          const matches = findMatches(state.doc, query, caseSensitive);
          // Start at the first match from the cursor on, like other editors.
          const from = state.selection.from;
          const first = matches.findIndex((m) => m.from >= from);
          const current = matches.length ? (first === -1 ? 0 : first) : -1;
          if (dispatch) {
            tr.setMeta(findKey, { query, caseSensitive, current } satisfies Meta);
            dispatch(current >= 0 ? reveal(tr, matches[current]) : tr);
          }
          return true;
        },
      findNext: () => go(1),
      findPrevious: () => go(-1),
      replaceCurrent:
        (text) =>
        ({ state, tr, dispatch }) => {
          const s = getState(state);
          const m = s.matches[s.current];
          if (!m) return false;
          if (dispatch) {
            tr.insertText(text, m.from, m.to);
            // The next match after the replaced one.
            const after = findMatches(tr.doc, s.query, s.caseSensitive);
            const pos = m.from + text.length;
            const i = after.findIndex((x) => x.from >= pos);
            const current = after.length ? (i === -1 ? 0 : i) : -1;
            tr.setMeta(findKey, { current } satisfies Meta);
            dispatch(current >= 0 ? reveal(tr, after[current]) : tr);
          }
          return true;
        },
      replaceAll:
        (text) =>
        ({ state, tr, dispatch }) => {
          const s = getState(state);
          if (s.matches.length === 0) return false;
          if (dispatch) {
            // Back to front, so earlier positions stay valid.
            for (const m of [...s.matches].reverse()) tr.insertText(text, m.from, m.to);
            tr.setMeta(findKey, { current: -1 } satisfies Meta);
            dispatch(tr);
          }
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: findKey,
        state: {
          init: () => EMPTY,
          apply(tr, prev, _old, state) {
            const meta = tr.getMeta(findKey) as Meta | undefined;
            if (!meta && !tr.docChanged) return prev;
            const query = meta?.query ?? prev.query;
            const caseSensitive = meta?.caseSensitive ?? prev.caseSensitive;
            const matches = query ? findMatches(state.doc, query, caseSensitive) : [];
            let current = meta?.current ?? prev.current;
            if (current >= matches.length) current = matches.length - 1;
            if (current < 0 && matches.length) current = meta?.current === -1 ? -1 : 0;
            return { query, caseSensitive, matches, current };
          },
        },
        props: {
          decorations(state) {
            const s = getState(state);
            if (!s.matches.length) return null;
            return DecorationSet.create(
              state.doc,
              s.matches.map((m, i) =>
                Decoration.inline(m.from, m.to, { class: i === s.current ? "find-match current" : "find-match" }),
              ),
            );
          },
        },
      }),
    ];
  },
});
