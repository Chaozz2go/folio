import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { createPage } from "../api/shelf";
import { fetchPdfBytes } from "./backgroundExtract";
import { extractText } from "./extractText";
import { pdfjs } from "./pdfjs";
import { pdfToMarkdown } from "./pdfToMarkdown";
import { findPage, takeJump } from "../search/jump";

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
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function PdfPage({ doc, num, zoom }: { doc: PDFDocumentProxy; num: number; zoom: number }) {
  const holder = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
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

  return (
    <div
      ref={holder}
      className="pdf-page"
      data-testid="pdf-page"
      style={size ? { width: size.w, height: size.h } : { width: 400, height: 560 }}
    >
      {visible && <canvas ref={canvas} />}
    </div>
  );
}

/** A PDF page: all pages in a column on a gray background, rendered lazily. */
export function PdfView({ pageId, title, onConverted, onError }: Props) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [converting, setConverting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let task: ReturnType<typeof pdfjs.getDocument> | null = null;
    setDoc(null);
    setFailed(false);
    void (async () => {
      try {
        const bytes = await fetchPdfBytes(pageId);
        if (cancelled) return;
        task = pdfjs.getDocument({ data: new Uint8Array(bytes) });
        const loaded = await task.promise;
        if (cancelled) return;
        setDoc(loaded);
      } catch (e) {
        console.error("PDF konnte nicht angezeigt werden", e);
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [pageId]);

  // Opened from the search: scroll to the PDF page with the match.
  const pagesBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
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
      <div className="paper-bg">
        {failed ? (
          <div className="pdf-error">PDF konnte nicht angezeigt werden.</div>
        ) : (
          doc && (
            <div className="pdf-pages" ref={pagesBox}>
              {Array.from({ length: doc.numPages }, (_, i) => (
                <PdfPage key={i} doc={doc} num={i + 1} zoom={zoom} />
              ))}
            </div>
          )
        )}
      </div>
    </div>
  );
}
