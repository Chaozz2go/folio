import Image from "@tiptap/extension-image";
import { mergeAttributes } from "@tiptap/core";
import { mediaKind } from "./media";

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

  // Same output as the stock serializer, except for the destination.
  renderMarkdown(node) {
    const src = typeof node.attrs?.src === "string" ? node.attrs.src : "";
    const dest = markdownDestination(src);
    const alt = node.attrs?.alt ?? "";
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
    return [
      "img",
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        src: this.options.resolveImage(src),
      }),
    ];
  },
});
