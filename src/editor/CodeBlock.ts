import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import type { NodeViewRendererProps } from "@tiptap/core";
import { CODE_LANGUAGES, canonicalLanguage, isHighlightable, lowlight } from "./codeLanguages";

const plain = (value: string) => ({ type: "root", children: [{ type: "text", value }] });

// Highlight only when a language was chosen: a block without one stays plain text
// instead of being guessed. Aliases such as `js` or `sh` use the listed grammar.
const editorLowlight = {
  ...lowlight,
  highlight: (language: string, value: string) =>
    isHighlightable(language) ? lowlight.highlight(canonicalLanguage(language), value) : plain(value),
  highlightAuto: (value: string) => plain(value),
};

/**
 * Code block with syntax highlighting and a language picker in its top corner.
 * The language is stored after the opening fence (```python), as everywhere else.
 */
export const CodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ({ node: initial, editor, getPos }: NodeViewRendererProps) => {
      let node = initial;
      const dom = document.createElement("div");
      dom.className = "code-block";

      const select = document.createElement("select");
      select.className = "code-lang";
      select.contentEditable = "false";
      select.setAttribute("aria-label", "Programmiersprache");
      select.title = "Programmiersprache für die Hervorhebung";
      for (const l of CODE_LANGUAGES) select.add(new Option(l.label, l.id));
      // An unlisted name from the file stays selected (and is kept) as it is.
      const extra = new Option("", "");
      extra.hidden = true;

      const pre = document.createElement("pre");
      const code = document.createElement("code");
      pre.append(code);
      dom.append(select, pre);

      const sync = () => {
        const raw = String(node.attrs.language ?? "");
        const id = canonicalLanguage(raw);
        code.className = raw ? `language-${raw}` : "";
        if (CODE_LANGUAGES.some((l) => l.id === id)) {
          extra.remove();
          select.value = id;
        } else {
          extra.value = raw;
          extra.text = raw;
          extra.hidden = false;
          if (!extra.parentNode) select.add(extra);
          select.value = raw;
        }
        select.disabled = !editor.isEditable;
        dom.dataset.language = isHighlightable(raw) ? canonicalLanguage(raw) : "";
      };
      sync();

      select.addEventListener("change", () => {
        const pos = typeof getPos === "function" ? getPos() : undefined;
        if (pos === undefined) return;
        editor
          .chain()
          .command(({ tr }) => {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, language: select.value || null });
            return true;
          })
          .focus(pos + 1 + node.content.size)
          .run();
      });

      // Read-only pages show the language but do not let it change.
      const onEditable = () => {
        select.disabled = !editor.isEditable;
      };
      editor.on("update", onEditable);
      editor.on("transaction", onEditable);

      return {
        dom,
        contentDOM: code,
        update(next) {
          if (next.type !== node.type) return false;
          node = next;
          sync();
          return true;
        },
        stopEvent: (event) => event.target === select,
        ignoreMutation: (m) => select.contains(m.target as Node) || m.target === dom,
        destroy() {
          editor.off("update", onEditable);
          editor.off("transaction", onEditable);
        },
      };
    };
  },
}).configure({ lowlight: editorLowlight, defaultLanguage: null });
