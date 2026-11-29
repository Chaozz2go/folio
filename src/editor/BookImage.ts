import Image from "@tiptap/extension-image";
import { mergeAttributes } from "@tiptap/core";

export interface BookImageOptions {
  /** Maps the relative `src` stored in the document to a URL the webview can load. */
  resolveImage: (relSrc: string) => string;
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

  renderHTML({ node, HTMLAttributes }) {
    const src = typeof node.attrs.src === "string" ? node.attrs.src : "";
    return [
      "img",
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        src: this.options.resolveImage(src),
      }),
    ];
  },
});
