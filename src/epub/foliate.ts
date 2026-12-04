import { withoutScripts } from "./sanitize";

/**
 * The few things Folio needs from foliate-js (the EPUB renderer), behind one small interface,
 * so the reader can be tested without it. Scripts in books never run: the app's CSP allows
 * only its own scripts, also inside the reader's frames.
 */

export interface TocItem {
  label: string;
  href: string;
  subitems?: TocItem[];
}

export interface Located {
  cfi: string;
  /** 0 … 1 through the whole book. */
  fraction: number;
  /** The chapter one is in (from the table of contents). */
  chapter?: string;
}

export interface EpubHandle {
  toc: TocItem[];
  title: string;
  next(): Promise<void>;
  prev(): Promise<void>;
  atStart(): boolean;
  atEnd(): boolean;
  goTo(target: string): Promise<void>;
  /** Text size in percent (100 = the book's own). */
  setStyle(style: { fontSize: number; color: string; background: string; link: string }): void;
  destroy(): void;
}

interface Options {
  /** Where the reader stopped (CFI); null: the start of the text. */
  at: string | null;
  onRelocate(where: Located): void;
  onExternalLink(href: string): void;
  /** Keys pressed while the book's frame has the focus. */
  onKey(e: KeyboardEvent): void;
  /** The mouse wheel turned over the book's frame. */
  onWheel(e: WheelEvent): void;
}

type FoliateView = HTMLElement & {
  book: { toc?: TocItem[]; metadata?: { title?: unknown }; getCover?(): Promise<Blob | null> };
  renderer: HTMLElement & { atStart: boolean; atEnd: boolean; setStyles?(css: string): void; next(): Promise<void>; prev(): Promise<void> };
  open(book: Blob | object): Promise<void>;
  init(o: { lastLocation: string | null; showTextStart: boolean }): Promise<void>;
  next(): Promise<void>;
  prev(): Promise<void>;
  goTo(target: string): Promise<unknown>;
  close(): void;
};

const textOf = (v: unknown): string =>
  typeof v === "string" ? v : v && typeof v === "object" ? String(Object.values(v as Record<string, unknown>)[0] ?? "") : "";

export async function openEpub(container: HTMLElement, file: Blob, o: Options): Promise<EpubHandle> {
  await import("foliate-js/view.js");
  const view = document.createElement("foliate-view") as FoliateView;
  view.className = "epub-frame";
  container.append(view);
  view.addEventListener("relocate", (e) => {
    const d = (e as CustomEvent).detail as { cfi: string; fraction?: number; tocItem?: { label?: string } };
    o.onRelocate({ cfi: d.cfi, fraction: d.fraction ?? 0, chapter: d.tocItem?.label });
  });
  view.addEventListener("external-link", (e) => {
    e.preventDefault();
    o.onExternalLink((e as CustomEvent).detail.href as string);
  });
  view.addEventListener("load", (e) => {
    const doc = (e as CustomEvent).detail.doc as Document;
    doc.addEventListener("keydown", o.onKey);
    doc.addEventListener("wheel", o.onWheel, { passive: false });
  });
  await view.open(file);
  // The second lock after the CSP: chapters lose scripts and event handlers before they show.
  const target = (view.book as { transformTarget?: EventTarget }).transformTarget;
  target?.addEventListener("data", (e) => {
    const detail = (e as CustomEvent).detail as { data: unknown; type: string };
    if (!/html|xml|svg/i.test(detail.type)) return;
    detail.data = Promise.resolve(detail.data).then((d) => (typeof d === "string" ? withoutScripts(d) : d));
  });
  view.renderer.setAttribute("flow", "paginated");
  view.renderer.setAttribute("max-inline-size", "720px");
  view.renderer.setAttribute("gap", "6%");
  await view.init({ lastLocation: o.at, showTextStart: true });
  return {
    toc: view.book.toc ?? [],
    title: textOf(view.book.metadata?.title),
    next: () => view.next(),
    prev: () => view.prev(),
    atStart: () => !!view.renderer.atStart,
    atEnd: () => !!view.renderer.atEnd,
    goTo: async (target) => void (await view.goTo(target)),
    setStyle: ({ fontSize, color, background, link }) =>
      view.renderer.setStyles?.(
        `html { font-size: ${fontSize}% !important; color: ${color}; background: ${background}; color-scheme: normal; }
         body { background: transparent !important; }
         a:link, a:visited { color: ${link}; }
         p, li, blockquote, dd { line-height: 1.5; }`,
      ),
    destroy: () => {
      view.close();
      view.remove();
    },
  };
}

async function load(file: Blob) {
  const { makeBook } = await import("foliate-js/view.js");
  // foliate tells the kinds of book apart by the file's name.
  return makeBook(file instanceof File ? file : new File([file], "buch.epub", { type: "application/epub+zip" }));
}

/** All the text of an EPUB (for the search). */
export async function epubText(file: Blob): Promise<string> {
  const book = await load(file);
  const parts: string[] = [];
  for (const section of book.sections ?? []) {
    try {
      const doc: Document | undefined = await section.createDocument?.();
      const text = doc?.body?.textContent?.replace(/\s+/g, " ").trim();
      if (text) parts.push(text);
    } catch {
      // a broken chapter does not stop the rest
    }
  }
  return parts.join("\n\n");
}

/** The cover picture an EPUB brings along, if any. */
export async function epubCover(file: Blob): Promise<Blob | null> {
  const book = await load(file);
  return (await book.getCover?.()) ?? null;
}
