import Blockquote from "@tiptap/extension-blockquote";
import { mergeAttributes } from "@tiptap/core";

/** The kinds of notice boxes, as GitHub writes them: `> [!WARNING]`. */
export const CALLOUTS = [
  { id: "note", label: "Hinweis" },
  { id: "tip", label: "Tipp" },
  { id: "important", label: "Wichtig" },
  { id: "warning", label: "Warnung" },
  { id: "caution", label: "Achtung" },
] as const;

export type CalloutType = (typeof CALLOUTS)[number]["id"];

const isCallout = (v: unknown): v is CalloutType => CALLOUTS.some((c) => c.id === v);
export const calloutLabel = (t: CalloutType) => CALLOUTS.find((c) => c.id === t)!.label;

const MARKER = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\r?\n|$)/i;

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    callout: {
      /** Turns the current block into a notice box of `type`, or changes its type. */
      setCallout: (type: CalloutType) => ReturnType;
      /** Turns a notice box back into normal text. */
      unsetCallout: () => ReturnType;
    };
  }
}

interface InlineToken {
  type: string;
  raw?: string;
  text?: string;
}

interface BlockToken {
  type: string;
  text?: string;
  raw?: string;
  tokens?: InlineToken[];
}

/** Splits `[!TYPE]` off the first paragraph of a blockquote token, if it has one. */
function takeMarker(tokens: BlockToken[]): { type: CalloutType | null; tokens: BlockToken[] } {
  const first = tokens[0];
  const lead = first?.type === "paragraph" ? first.tokens?.[0] : undefined;
  const m = lead?.type === "text" && lead.text ? MARKER.exec(lead.text) : null;
  if (!first || !lead || !m) return { type: null, tokens };
  const rest = lead.text!.slice(m[0].length);
  const inline = rest ? [{ ...lead, text: rest, raw: rest }, ...first.tokens!.slice(1)] : first.tokens!.slice(1);
  const out = inline.length ? [{ ...first, tokens: inline, text: first.text?.replace(MARKER, "") }, ...tokens.slice(1)] : tokens.slice(1);
  return { type: m[1].toLowerCase() as CalloutType, tokens: out };
}

/**
 * Blockquote that can also be a notice box (Hinweis, Tipp, Wichtig, Warnung,
 * Achtung). In Markdown a box is a quote starting with `[!TYPE]`, as on GitHub,
 * so the files stay readable everywhere.
 */
export const QuoteOrCallout = Blockquote.extend({
  addAttributes() {
    return {
      callout: {
        default: null,
        parseHTML: (el) => {
          const v = el.getAttribute("data-callout");
          return isCallout(v) ? v : null;
        },
        renderHTML: () => ({}),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-callout]", priority: 60 }, { tag: "blockquote" }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const type = node.attrs.callout as CalloutType | null;
    if (!type) return ["blockquote", mergeAttributes(this.options.HTMLAttributes, HTMLAttributes), 0];
    return [
      "div",
      mergeAttributes(HTMLAttributes, { class: `callout callout-${type}`, "data-callout": type }),
      ["div", { class: "callout-title", contenteditable: "false" }, calloutLabel(type)],
      ["div", { class: "callout-body" }, 0],
    ];
  },

  parseMarkdown: (token, helpers) => {
    const parse = helpers.parseBlockChildren ?? helpers.parseChildren;
    const { type, tokens } = takeMarker((token.tokens ?? []) as BlockToken[]);
    const children = parse(tokens as never);
    // A box needs at least one block inside.
    const content = children.length ? children : [{ type: "paragraph" }];
    return helpers.createNode("blockquote", type ? { callout: type } : undefined, content as never);
  },

  renderMarkdown(node, helpers, ctx) {
    const body = this.parent?.(node, helpers, ctx) ?? "";
    const type = node.attrs?.callout as CalloutType | null | undefined;
    if (!type) return body;
    return `> [!${type.toUpperCase()}]\n${body || ">"}`;
  },

  addCommands() {
    return {
      ...this.parent?.(),
      setCallout:
        (type) =>
        ({ editor, commands }) => {
          if (editor.isActive(this.name)) return commands.updateAttributes(this.name, { callout: type });
          return commands.wrapIn(this.name, { callout: type });
        },
      unsetCallout:
        () =>
        ({ commands }) =>
          commands.lift(this.name),
    };
  },
});
