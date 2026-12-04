import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { createPage } from "../api/shelf";
import { fetchPdfBytes } from "./backgroundExtract";
import { extractText } from "./extractText";
import { pdfjs } from "./pdfjs";
import { openPdf } from "../book/pageCache";
import { pdfToMarkdown } from "./pdfToMarkdown";
import { findPage, takeJump } from "../search/jump";
import { clearMarks, markTerms } from "./textMarks";
import { loadPosition, savePosition } from "../hefte/readingState";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const STEP = 0.25;
const DEFAULT_ZOOM = 1.25;

interface Props {
  pageId: string;
  title: string;
  /** A text page was created from this PDF. */
  onConverted(newPageId: string): void;
  onError(message: string): void;
  /** Full screen: arrow keys and Page Up/Down turn one PDF page at a time. */
  paged?: boolean;
  /** Turned on past the last PDF page (full screen): the next page of the book. */
  onPastEnd?(): void;
  /** Turned back before the first PDF page (full screen). */
  onBeforeStart?(): void;
  /** The shelf's folder: where the reader stopped is kept (per person) and found again. */
  shelf?: string;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

interface PageProps {
  doc: PDFDocumentProxy;
  num: number;
  zoom: number;
  /** Search words to mark on this page (from a search jump). */
  marks: string[] | null;
}

function PdfPage({ doc, num, zoom, marks }: PageProps) {
  const holder = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const textBox = useRef<HTMLDivElement>(null);
  // Counts finished text layer renders, so the marks are set again after a zoom.
  const [textReady, setTextReady] = useState(0);
  // The marks already scrolled to: zooming marks again but does not scroll back.
  const scrolledFor = useRef<string[] | null>(null);
  const [visible, setVisible] = useState(false);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  // Reserve the page's space right away so scrolling stays stable.
  useEffect(() => {
    let cancelled = false;
    doc
      .getPage(num)
      .then((page) => {
        const vp = page.getViewport({ scale: zoom });
        if (!cancelled) setSize({ w: vp.width, h: vp.height });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [doc, num, zoom]);

  useEffect(() => {
    const el = holder.current;
    if (!el || visible) return;
    const io = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setVisible(true),
      { rootMargin: "400px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || !canvas.current) return;
    const target = canvas.current;
    let cancelled = false;
    let task: { cancel(): void; promise: Promise<unknown> } | null = null;
    void (async () => {
      try {
        const page = await doc.getPage(num);
        const dpr = window.devicePixelRatio || 1;
        const vp = page.getViewport({ scale: zoom * dpr });
        target.width = Math.floor(vp.width);
        target.height = Math.floor(vp.height);
        target.style.width = `${Math.floor(vp.width / dpr)}px`;
        target.style.height = `${Math.floor(vp.height / dpr)}px`;
        if (cancelled) return;
        task = page.render({ canvas: target, viewport: vp });
        await task.promise;
      } catch {
        // cancelled renders reject; a real failure leaves the page blank
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, num, zoom, visible]);

  // Invisible but selectable text over the picture, so text can be marked and copied.
  useEffect(() => {
    const box = textBox.current;
    if (!visible || !box) return;
    let cancelled = false;
    let layer: { cancel(): void } | null = null;
    void (async () => {
      try {
        const page = await doc.getPage(num);
        const content = await page.getTextContent();
        if (cancelled) return;
        box.replaceChildren();
        const tl = new pdfjs.TextLayer({
          textContentSource: content,
          container: box,
          viewport: page.getViewport({ scale: zoom }),
        });
        layer = tl;
        await tl.render();
        if (!cancelled) setTextReady((n) => n + 1);
      } catch {
        // without text the page is still shown as a picture
      }
    })();
    return () => {
      cancelled = true;
      layer?.cancel();
    };
  }, [doc, num, zoom, visible]);

  useEffect(() => {
    const box = textBox.current;
    if (!box || !textReady) return;
    clearMarks(box);
    if (!marks) return;
    const found = markTerms(box, marks);
    if (scrolledFor.current === marks) return;
    scrolledFor.current = marks;
    found[0]?.scrollIntoView?.({ block: "center" });
  }, [marks, textReady]);

  const style = {
    ...(size ? { width: size.w, height: size.h } : { width: 400, height: 560 }),
    "--total-scale-factor": zoom,
  } as CSSProperties;

  return (
    <div ref={holder} className="pdf-page" data-testid="pdf-page" style={style}>
      {visible && <canvas ref={canvas} />}
      {visible && <div ref={textBox} className="textLayer" />}
    </div>
  );
}

/** A PDF page: all pages in a column on a gray background, rendered lazily. */
export function PdfView({ pageId, title, onConverted, onError, paged, onPastEnd, onBeforeStart, shelf }: Props) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [converting, setConverting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setDoc(null);
    setFailed(false);
    // Opened ahead while the page before was shown, if it was (turning pages is then quick).
    const shown = openPdf(pageId);
    shown.doc.then(
      (loaded) => {
        if (!cancelled) setDoc(loaded);
      },
      (e) => {
        console.error("PDF konnte nicht angezeigt werden", e);
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
      shown.release();
    };
  }, [pageId]);

  // Opened from the search: scroll to the PDF page with the match and mark the words there.
  const pagesBox = useRef<HTMLDivElement>(null);
  const [marked, setMarked] = useState<{ page: number; terms: string[] } | null>(null);
  useEffect(() => {
    setMarked(null);
    if (!doc) return;
    let cancelled = false;
    const jump = async () => {
      const terms = takeJump(pageId);
      if (!terms) return;
      const texts: string[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const content = await (await doc.getPage(n)).getTextContent();
        texts.push(content.items.map((it) => ("str" in it ? it.str : "")).join(" "));
      }
      const i = findPage(texts, terms);
      if (cancelled || i === null) return;
      setMarked({ page: i, terms });
      pagesBox.current?.children[i]?.scrollIntoView?.({ block: "start" });
    };
    const run = () => void jump().catch(() => {});
    run();
    window.addEventListener("buchapp:jump", run);
    return () => {
      cancelled = true;
      window.removeEventListener("buchapp:jump", run);
    };
  }, [doc, pageId]);

  // Full screen: one PDF page per key. Where the reader is follows scrolling as well.
  const scrollerRef = useRef<HTMLDivElement>(null);
  const shownPage = useRef(0);
  const show = (i: number) => {
    shownPage.current = i;
    if (shelf && doc) savePosition(shelf, pageId, { page: i, fraction: Math.min(1, (i + 1) / doc.numPages) });
  };
  const showRef = useRef(show);
  showRef.current = show;
  useEffect(() => {
    shownPage.current = 0;
  }, [pageId]);
  // Opened again: at the page read last (unless a search hit says where to go).
  useEffect(() => {
    if (!doc || !shelf) return;
    const at = loadPosition(shelf, pageId)?.page ?? 0;
    if (at <= 0 || at >= doc.numPages) return;
    shownPage.current = at;
    const t = setTimeout(() => {
      if (!marked) pagesBox.current?.children[at]?.scrollIntoView?.({ block: "start" });
    }, 0);
    return () => clearTimeout(t);
    // Only when the document arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const onScroll = () => {
      const kids = Array.from(pagesBox.current?.children ?? []) as HTMLElement[];
      let i = 0;
      kids.forEach((k, n) => {
        if (k.offsetTop - el.offsetTop <= el.scrollTop + 20) i = n;
      });
      if (i !== shownPage.current) showRef.current(i);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [doc]);
  const edges = useRef({ onPastEnd, onBeforeStart });
  edges.current = { onPastEnd, onBeforeStart };
  useEffect(() => {
    if (!paged || !doc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (document.querySelector(".dialog-overlay, [role=dialog]")) return;
      const dir = e.key === "ArrowRight" || e.key === "PageDown" ? 1 : e.key === "ArrowLeft" || e.key === "PageUp" ? -1 : 0;
      if (!dir) return;
      e.preventDefault();
      if (e.repeat && (shownPage.current + dir < 0 || shownPage.current + dir >= doc.numPages)) return;
      const next = shownPage.current + dir;
      if (next >= doc.numPages) return edges.current.onPastEnd?.();
      if (next < 0) return edges.current.onBeforeStart?.();
      showRef.current(next);
      pagesBox.current?.children[next]?.scrollIntoView?.({ block: "start" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paged, doc]);

  async function convert() {
    setConverting(true);
    try {
      const pages = await extractText(await fetchPdfBytes(pageId));
      const chapterId = pageId.slice(0, pageId.lastIndexOf("/"));
      const created = await createPage(chapterId, `${title} (Text)`, pageId, pdfToMarkdown(pages));
      onConverted(created.id);
    } catch (e) {
      onError(`Text konnte nicht übernommen werden: ${errText(e)}`);
    } finally {
      setConverting(false);
    }
  }

  const changeZoom = (delta: number) =>
    setZoom((z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round((z + delta) * 100) / 100)));
  // Ctrl + mouse wheel zooms; a native listener, since React's wheel events cannot stop scrolling.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.deltaY === 0) return;
      e.preventDefault();
      setZoom((z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round((z + (e.deltaY < 0 ? STEP : -STEP)) * 100) / 100)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div className="pdf-view">
      <div className="toolbar">
        <button
          type="button"
          className="tb-btn"
          aria-label="Verkleinern"
          disabled={zoom <= MIN_ZOOM}
          onClick={() => changeZoom(-STEP)}
        >
          −
        </button>
        <span className="pdf-zoom">{Math.round((zoom / DEFAULT_ZOOM) * 100)} %</span>
        <button
          type="button"
          className="tb-btn"
          aria-label="Vergrößern"
          disabled={zoom >= MAX_ZOOM}
          onClick={() => changeZoom(STEP)}
        >
          +
        </button>
        <span className="tb-sep" />
        <button
          type="button"
          className="tb-btn"
          disabled={converting || !doc}
          onClick={() => void convert()}
        >
          Als Text übernehmen
        </button>
      </div>
      <div className="paper-bg" ref={scrollerRef}>
        {failed ? (
          <div className="pdf-error">PDF konnte nicht angezeigt werden.</div>
        ) : (
          doc && (
            <div className="pdf-pages" ref={pagesBox}>
              {Array.from({ length: doc.numPages }, (_, i) => (
                <PdfPage
                  key={i}
                  doc={doc}
                  num={i + 1}
                  zoom={zoom}
                  marks={marked?.page === i ? marked.terms : null}
                />
              ))}
            </div>
          )
        )}
      </div>
    </div>
  );
}
