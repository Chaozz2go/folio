import Image from "@tiptap/extension-image";
import { mergeAttributes } from "@tiptap/core";
import { mediaKind } from "./media";

const MIN_WIDTH = 48;

/** A sensible pixel width from a stored value, else null. */
export function widthOf(v: unknown): number | null {
  const n = typeof v === "number" ? v : parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) && n >= MIN_WIDTH && n <= 4000 ? Math.round(n) : null;
}

/** "Foto|300" → alt "Foto", width 300. */
export function splitWidth(text: string): { alt: string; width: number | null } {
  const m = /^(.*)\|(\d{2,4})$/.exec(text);
  const width = m ? widthOf(m[2]) : null;
  return width ? { alt: m![1], width } : { alt: text, width: null };
}

export interface BookImageOptions {
  /** Maps the relative `src` stored in the document to a URL the webview can load. */
  resolveImage: (relSrc: string) => string;
}

/**
 * Markdown link destination for `src`. A src with spaces or parentheses is only
 * valid CommonMark inside angle brackets (`<a (2).png>`); plain ones stay bare.
 */
export function markdownDestination(src: string): string {
  if (!/[\s()<>]/.test(src)) return src;
  return `<${src.replace(/[<>\\]/g, (c) => `\\${c}`)}>`;
}

/**
 * Image node whose `src` attribute stays relative (e.g. `../bilder/x.png`) in the
 * document and in Markdown. Only the rendered `<img>` uses `resolveImage(src)`.
 */
export const BookImage = Image.extend<BookImageOptions & ReturnType<NonNullable<typeof Image.config.addOptions>>>({
  addOptions() {
    return {
      ...this.parent!(),
      resolveImage: (relSrc: string) => relSrc,
    };
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      // Shown width in pixels (null: as wide as the page allows).
      width: {
        default: null,
        parseHTML: (el) => widthOf(el.getAttribute("width")),
        renderHTML: () => ({}),
      },
    };
  },

  // "![Beschreibung|300](bild.png)": the number after "|" is the width (as in Obsidian).
  parseMarkdown: (token, helpers) => {
    const { alt, width } = splitWidth(String(token.text ?? ""));
    return helpers.createNode("image", { src: token.href, title: token.title || null, alt, width });
  },

  // Same output as the stock serializer, except for the destination and the width.
  renderMarkdown(node) {
    const src = typeof node.attrs?.src === "string" ? node.attrs.src : "";
    const dest = markdownDestination(src);
    const width = widthOf(node.attrs?.width);
    const alt = `${node.attrs?.alt ?? ""}${width ? `|${width}` : ""}`;
    const title = node.attrs?.title ?? "";
    return title ? `![${alt}](${dest} "${title}")` : `![${alt}](${dest})`;
  },

  renderHTML({ node, HTMLAttributes }) {
    const src = typeof node.attrs.src === "string" ? node.attrs.src : "";
    const kind = mediaKind(src);
    if (kind !== "image") {
      // Music and videos play right in the text; the Markdown stays `![…](src)`.
      return [
        kind,
        {
          src: this.options.resolveImage(src),
          controls: "true",
          preload: "metadata",
          contenteditable: "false",
          class: `page-media page-${kind}`,
          title: typeof node.attrs.alt === "string" ? node.attrs.alt : "",
        },
      ];
    }
    const width = widthOf(node.attrs.width);
    return [
      "img",
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        src: this.options.resolveImage(src),
        ...(width ? { width: String(width), style: `width: ${width}px` } : {}),
      }),
    ];
  },

  // Pictures get a grip in the corner to make them smaller or larger while editing.
  addNodeView() {
    return ({ node: initial, editor, getPos, HTMLAttributes }) => {
      let node = initial;
      const src = () => (typeof node.attrs.src === "string" ? node.attrs.src : "");
      if (mediaKind(src()) !== "image") {
        // Music and videos: the plain element, as rendered elsewhere.
        const kind = mediaKind(src());
        const el = document.createElement(kind) as HTMLMediaElement;
        el.src = this.options.resolveImage(src());
        el.controls = true;
        el.preload = "metadata";
        el.contentEditable = "false";
        el.className = `page-media page-${kind}`;
        el.title = typeof node.attrs.alt === "string" ? node.attrs.alt : "";
        return { dom: el };
      }
      const dom = document.createElement("div");
      dom.className = "page-image";
      const img = document.createElement("img");
      for (const [k, v] of Object.entries(HTMLAttributes)) if (v != null && k !== "src") img.setAttribute(k, String(v));
      const grip = document.createElement("span");
      grip.className = "image-grip";
      grip.title = "Ziehen: Größe ändern · Doppelklick: volle Breite";
      grip.contentEditable = "false";
      dom.append(img, grip);

      const show = () => {
        img.src = this.options.resolveImage(src());
        img.alt = typeof node.attrs.alt === "string" ? node.attrs.alt : "";
        const w = widthOf(node.attrs.width);
        img.style.width = w ? `${w}px` : "";
        grip.hidden = !editor.isEditable;
      };
      show();
      const onEditable = () => (grip.hidden = !editor.isEditable);
      editor.on("transaction", onEditable);

      const setWidth = (width: number | null) => {
        const pos = typeof getPos === "function" ? getPos() : undefined;
        if (pos === undefined) return;
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, width }));
      };

      let start: { x: number; width: number; max: number } | null = null;
      grip.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const max = dom.parentElement?.getBoundingClientRect().width || 2000;
        start = { x: e.clientX, width: img.getBoundingClientRect().width || img.naturalWidth || 300, max };
        grip.setPointerCapture?.(e.pointerId);
        dom.classList.add("resizing");
      });
      grip.addEventListener("pointermove", (e) => {
        if (!start) return;
        const w = Math.round(Math.min(start.max, Math.max(MIN_WIDTH, start.width + e.clientX - start.x)));
        img.style.width = `${w}px`;
      });
      grip.addEventListener("pointerup", (e) => {
        if (!start) return;
        grip.releasePointerCapture?.(e.pointerId);
        dom.classList.remove("resizing");
        const w = Math.round(parseFloat(img.style.width));
        // Dragged to the full width: no fixed width needed.
        setWidth(w >= start.max - 2 ? null : w);
        start = null;
      });
      grip.addEventListener("dblclick", (e) => {
        e.preventDefault();
        setWidth(null);
      });

      return {
        dom,
        update(next) {
          if (next.type !== node.type || mediaKind(String(next.attrs.src ?? "")) !== "image") return false;
          node = next;
          show();
          return true;
        },
        stopEvent: (e) => grip.contains(e.target as Node),
        ignoreMutation: () => true,
        destroy() {
          editor.off("transaction", onEditable);
        },
      };
    };
  },
});
