import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import type { NodeViewRendererProps } from "@tiptap/core";
import { CODE_LANGUAGES, canonicalLanguage, isHighlightable, lowlight } from "./codeLanguages";
import { isDiagram, renderDiagram } from "./diagram";

const svg = (paths: string) =>
  `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const COPY_ICON = svg(
  '<rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
);
const CHECK_ICON = svg('<path d="M20 6 9 17l-5-5"/>');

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

      // Header: language on the left, copy on the right. Not part of the text.
      const head = document.createElement("div");
      head.className = "code-head";
      head.contentEditable = "false";
      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "code-copy";
      copy.title = "Code kopieren";
      copy.setAttribute("aria-label", "Code kopieren");
      copy.innerHTML = COPY_ICON;
      head.append(select, copy);

      const body = document.createElement("div");
      body.className = "code-body";
      const gutter = document.createElement("div");
      gutter.className = "code-gutter";
      gutter.contentEditable = "false";
      gutter.setAttribute("aria-hidden", "true");
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      // Code is no prose: no red lines under commands and variable names.
      pre.spellcheck = false;
      pre.append(code);
      body.append(gutter, pre);
      // Mermaid blocks: the drawn diagram under the code.
      const preview = document.createElement("div");
      preview.className = "code-diagram";
      preview.contentEditable = "false";
      preview.hidden = true;
      dom.append(head, body, preview);

      let drawn: string | null = null;
      let drawTimer: ReturnType<typeof setTimeout> | undefined;
      const drawDiagram = () => {
        const raw = String(node.attrs.language ?? "");
        if (!isDiagram(raw)) {
          preview.hidden = true;
          preview.replaceChildren();
          drawn = null;
          return;
        }
        preview.hidden = false;
        const source = node.textContent;
        if (source === drawn) return;
        drawn = source;
        clearTimeout(drawTimer);
        drawTimer = setTimeout(() => {
          if (!source.trim()) {
            preview.className = "code-diagram empty";
            preview.textContent = "Leeres Diagramm";
            return;
          }
          renderDiagram(source).then(
            (svg) => {
              if (drawn !== source) return;
              preview.className = "code-diagram";
              preview.innerHTML = svg;
            },
            (e: Error) => {
              if (drawn !== source) return;
              preview.className = "code-diagram error";
              preview.textContent = `Diagramm-Fehler: ${e.message.split("\n")[0]}`;
            },
          );
        }, 250);
      };
      // Dark or light look: draw again in the new colors.
      const onTheme = () => {
        drawn = null;
        drawDiagram();
      };
      window.addEventListener("folio:theme", onTheme);

      let lines = 0;
      const numberLines = () => {
        const n = Math.max(1, node.textContent.split("\n").length);
        if (n === lines) return;
        lines = n;
        gutter.textContent = Array.from({ length: n }, (_, i) => String(i + 1)).join("\n");
      };

      let copiedTimer: ReturnType<typeof setTimeout> | undefined;
      copy.addEventListener("click", () => {
        void navigator.clipboard?.writeText(node.textContent).then(() => {
          copy.innerHTML = CHECK_ICON;
          copy.classList.add("done");
          clearTimeout(copiedTimer);
          copiedTimer = setTimeout(() => {
            copy.innerHTML = COPY_ICON;
            copy.classList.remove("done");
          }, 1500);
        });
      });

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
        dom.dataset.language = isHighlightable(raw) ? canonicalLanguage(raw) : isDiagram(raw) ? "mermaid" : "";
        numberLines();
        drawDiagram();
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
        stopEvent: (event) => head.contains(event.target as Node),
        ignoreMutation: (m) =>
          head.contains(m.target as Node) ||
          gutter.contains(m.target as Node) ||
          preview.contains(m.target as Node) ||
          m.target === dom ||
          m.target === body,
        destroy() {
          clearTimeout(copiedTimer);
          clearTimeout(drawTimer);
          window.removeEventListener("folio:theme", onTheme);
          editor.off("update", onEditable);
          editor.off("transaction", onEditable);
        },
      };
    };
  },
}).configure({ lowlight: editorLowlight, defaultLanguage: null });
