import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { createPage } from "../api/shelf";
import { fetchPdfBytes } from "./backgroundExtract";
import { extractText } from "./extractText";
import { pdfjs } from "./pdfjs";
import { forget, openPdf } from "../book/pageCache";
import { pdfToMarkdown } from "./pdfToMarkdown";
import { findPage, takeJump } from "../search/jump";
import { clearMarks, markTerms } from "./textMarks";
import { loadPosition, savePosition } from "../hefte/readingState";
import { listComments, removeStamp, saveStamped, stampInfo, stampOriginal } from "../api/shelf";
import { drawStamp, type StampInfo } from "../akte/stamp";
import { StampDialog } from "../akte/StampDialog";
import type { Comment } from "../api/types";
import { COMMENTS_SAVED, PDF_SHOW, areaRects, type PdfArea } from "../comments/pdfAreas";
import { COMMENTS_CHANGED } from "../comments/QuickComment";
import { COMMENTS_POLL_MS } from "../comments/CommentsPanel";
import { MessageSquarePlus, SquareDashed, Stamp } from "lucide-react";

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
  /** A place was marked (text or a drawn area) to comment on. */
  onMark?(mark: { quote: string; area: PdfArea }): void;
  /** A comment's mark was clicked. With it, the open comments' places are shown. */
  onOpenComment?(id: string): void;
  /** Eingangsstempel can be set (Akten); the name the stamp suggests. */
  stamp?: { userName: string };
  /** A locked book: asks first whether to unlock it (text taken over, stamps). */
  mayChange?(): Promise<boolean>;
}

type Rect = [number, number, number, number];
/** A comment's place on one page. */
interface Note {
  id: string;
  title: string;
  rects: Rect[];
}
const pct = (v: number) => `${Math.round(v * 10000) / 100}%`;

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

interface PageProps {
  doc: PDFDocumentProxy;
  num: number;
  zoom: number;
  /** Search words to mark on this page (from a search jump). */
  marks: string[] | null;
  /** The open comments' places on this page. */
  notes?: Note[];
  onOpenNote?(id: string): void;
  /** A place to light up for a moment (a comment was chosen). */
  flash?: { rects: Rect[]; n: number } | null;
  /** Drawing an area: the drawn rectangle (fractions of the page). */
  drawing?: boolean;
  onDrawn?(rect: Rect): void;
  /** Placing a stamp: the place clicked (fractions of the page as shown). */
  placing?: boolean;
  onPlaced?(x: number, y: number): void;
}

function PdfPage({ doc, num, zoom, marks, notes = [], onOpenNote, flash, drawing, onDrawn, placing, onPlaced }: PageProps) {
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

  // Drawing an area: from where the mouse went down to where it goes up.
  const [drag, setDrag] = useState<{ x: number; y: number; x2: number; y2: number } | null>(null);
  const at = (e: { clientX: number; clientY: number }) => {
    const b = holder.current!.getBoundingClientRect();
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return { x: clamp((e.clientX - b.left) / (b.width || 1)), y: clamp((e.clientY - b.top) / (b.height || 1)) };
  };
  const dragRect = (d: NonNullable<typeof drag>): Rect => [Math.min(d.x, d.x2), Math.min(d.y, d.y2), Math.abs(d.x2 - d.x), Math.abs(d.y2 - d.y)];

  // The place a comment asked for: into view (once per request).
  const flashBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (flash) flashBox.current?.scrollIntoView?.({ block: "center" });
  }, [flash]);

  return (
    <div
      ref={holder}
      className={`pdf-page${drawing || placing ? " drawing" : ""}`}
      data-testid="pdf-page"
      style={style}
      onMouseDown={(e) => {
        if (placing && e.button === 0) {
          e.preventDefault();
          const p = at(e);
          onPlaced?.(p.x, p.y);
          return;
        }
        if (!drawing || e.button !== 0) return;
        e.preventDefault();
        const p = at(e);
        setDrag({ x: p.x, y: p.y, x2: p.x, y2: p.y });
      }}
      onMouseMove={(e) => {
        if (!drag) return;
        const p = at(e);
        setDrag({ ...drag, x2: p.x, y2: p.y });
      }}
      onMouseUp={(e) => {
        if (!drag) return;
        const p = at(e);
        const r = dragRect({ ...drag, x2: p.x, y2: p.y });
        setDrag(null);
        if (r[2] > 0.01 && r[3] > 0.005) onDrawn?.(r);
      }}
    >
      {visible && <canvas ref={canvas} />}
      {visible && <div ref={textBox} className="textLayer" />}
      {notes.map((n) =>
        n.rects.map((r, k) => (
          <button
            key={`${n.id}:${k}`}
            type="button"
            className="pdf-note"
            title={n.title}
            aria-label={`Kommentar: ${n.title}`}
            style={{ left: pct(r[0]), top: pct(r[1]), width: pct(r[2]), height: pct(r[3]) }}
            onClick={() => onOpenNote?.(n.id)}
          />
        )),
      )}
      {flash?.rects.map((r, k) => (
        <div
          key={`flash:${flash.n}:${k}`}
          ref={k === 0 ? flashBox : undefined}
          className="pdf-note-flash"
          style={{ left: pct(r[0]), top: pct(r[1]), width: pct(r[2]), height: pct(r[3]) }}
        />
      ))}
      {drag && (
        <div
          className="pdf-note-drawing"
          style={{ left: pct(dragRect(drag)[0]), top: pct(dragRect(drag)[1]), width: pct(dragRect(drag)[2]), height: pct(dragRect(drag)[3]) }}
        />
      )}
    </div>
  );
}

/** A PDF page: all pages in a column on a gray background, rendered lazily. */
export function PdfView({ pageId, title, onConverted, onError, paged, onPastEnd, onBeforeStart, shelf, onMark, onOpenComment, stamp, mayChange }: Props) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [converting, setConverting] = useState(false);
  // Counts writes of the file (a stamp): the PDF is opened again.
  const [written, setWritten] = useState(0);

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
  }, [pageId, written]);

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

  // Comments with a place: shown on their pages, kept up to date.
  const [notes, setNotes] = useState<Comment[]>([]);
  const withNotes = !!onOpenComment;
  useEffect(() => {
    if (!withNotes) return;
    let gone = false;
    const load = () =>
      void Promise.resolve()
        .then(() => listComments(pageId))
        .then(
          (list) => !gone && setNotes(Array.isArray(list) ? list : []),
          () => {},
        );
    const mine = (e: Event) => (e as CustomEvent<string>).detail === pageId && load();
    load();
    window.addEventListener(COMMENTS_CHANGED, mine);
    window.addEventListener(COMMENTS_SAVED, mine);
    const t = setInterval(load, COMMENTS_POLL_MS);
    return () => {
      gone = true;
      clearInterval(t);
      window.removeEventListener(COMMENTS_CHANGED, mine);
      window.removeEventListener(COMMENTS_SAVED, mine);
    };
  }, [pageId, withNotes]);
  const notesOn = (page: number): Note[] =>
    notes
      .filter((c) => !c.parent && !c.resolved && c.area?.page === page)
      .map((c) => ({ id: c.id, title: `${c.user}: ${c.text}`, rects: c.area!.rects }));

  // A comment was chosen: its place lights up.
  const [flash, setFlash] = useState<{ page: number; rects: Rect[]; n: number } | null>(null);
  useEffect(() => {
    const show = (e: Event) => {
      const d = (e as CustomEvent<{ pageId: string; area: PdfArea }>).detail;
      if (d.pageId !== pageId) return;
      setFlash((f) => ({ page: d.area.page, rects: d.area.rects, n: (f?.n ?? 0) + 1 }));
    };
    window.addEventListener(PDF_SHOW, show);
    return () => window.removeEventListener(PDF_SHOW, show);
  }, [pageId]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 2500);
    return () => clearTimeout(t);
  }, [flash]);

  // Marking: an area drawn with the mouse, or text selected on a page.
  const [drawing, setDrawing] = useState(false);
  const [picked, setPicked] = useState<{ x: number; y: number; quote: string; area: PdfArea } | null>(null);
  const takeSelection = () => {
    const sel = window.getSelection();
    const text = sel?.toString().replace(/\s+/g, " ").trim() ?? "";
    if (!sel || !text || sel.rangeCount === 0 || !pagesBox.current) return setPicked(null);
    const range = sel.getRangeAt(0);
    const start = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
    const pageEl = start?.closest(".pdf-page");
    if (!pageEl || !pagesBox.current.contains(pageEl) || typeof range.getClientRects !== "function") return setPicked(null);
    const page = Array.from(pagesBox.current.children).indexOf(pageEl);
    const rects = areaRects(Array.from(range.getClientRects()), pageEl.getBoundingClientRect());
    if (page < 0 || rects.length === 0) return setPicked(null);
    const last = range.getBoundingClientRect();
    const host = scrollerRef.current!.getBoundingClientRect();
    setPicked({
      x: last.right - host.left + scrollerRef.current!.scrollLeft,
      y: last.bottom - host.top + scrollerRef.current!.scrollTop + 6,
      quote: text.slice(0, 300),
      area: { page, rects },
    });
  };

  // Eingangsstempel: the one there (if any), placing a new one, the dialog.
  const stampOn = !!stamp;
  const [stamped, setStamped] = useState<StampInfo | null>(null);
  // The file's fingerprint as Folio saw it last: a write over a file changed since is refused.
  const [seen, setSeen] = useState<string | null>(null);
  const [placing, setPlacing] = useState<{ date: string; name: string } | null>(null);
  const [stampEdit, setStampEdit] = useState<StampInfo | null>(null);
  const [stamping, setStamping] = useState(false);
  useEffect(() => {
    setStamped(null);
    setSeen(null);
    setPlacing(null);
    setStampEdit(null);
    if (!stampOn) return;
    let gone = false;
    Promise.resolve()
      .then(() => stampInfo(pageId))
      .then(
        (s) => {
          if (gone || !s) return;
          setStamped(s.stamp ?? null);
          setSeen(s.current);
        },
        () => {},
      );
    return () => {
      gone = true;
    };
  }, [pageId, stampOn]);
  useEffect(() => {
    if (!placing) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPlacing(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [placing]);
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const stampWritten = (s: StampInfo | null, now: string) => {
    setStamped(s);
    setSeen(now);
    setStampEdit(null);
    forget([pageId]);
    setWritten((n) => n + 1);
  };
  async function writeStamp(s: StampInfo) {
    setStamping(true);
    try {
      if (seen === null) throw new Error("Das Dokument ist noch nicht geladen.");
      const out = await drawStamp(new Uint8Array(await stampOriginal(pageId)), s);
      stampWritten(s, await saveStamped(pageId, out, s, seen));
    } catch (e) {
      onError(`Stempel ging nicht: ${errText(e)}`);
    } finally {
      setStamping(false);
    }
  }
  async function takeOffStamp() {
    setStamping(true);
    try {
      if (seen === null) throw new Error("Das Dokument ist noch nicht geladen.");
      stampWritten(null, await removeStamp(pageId, seen));
    } catch (e) {
      onError(`Stempel ließ sich nicht entfernen: ${errText(e)}`);
    } finally {
      setStamping(false);
    }
  }

  async function convert() {
    if (mayChange && !(await mayChange())) return;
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
        {stamp && (
          <>
            <span className="tb-sep" />
            <button
              type="button"
              className={`tb-btn${placing ? " on" : ""}`}
              aria-pressed={!!placing}
              title={stamped ? "Eingangsstempel ändern, verschieben oder entfernen" : "Eingangsstempel setzen: danach auf die Stelle der Seite klicken"}
              disabled={!doc || stamping || seen === null}
              onClick={() =>
                void (async () => {
                  if (placing) return setPlacing(null);
                  if (mayChange && !(await mayChange())) return;
                  if (stamped) return setStampEdit(stamped);
                  setDrawing(false);
                  setPlacing({ date: today(), name: stamp.userName });
                })()
              }
            >
              <Stamp size={15} />
              Eingangsstempel
            </button>
            {placing && <span className="pdf-hint">Stelle anklicken · Esc bricht ab</span>}
          </>
        )}
        {onMark && (
          <>
            <span className="tb-sep" />
            <button
              type="button"
              className={`tb-btn${drawing ? " on" : ""}`}
              aria-pressed={drawing}
              title="Einen Bereich aufziehen und kommentieren (Text markieren geht auch direkt)"
              disabled={!doc}
              onClick={() => {
                setPlacing(null);
                setDrawing((d) => !d);
              }}
            >
              <SquareDashed size={15} />
              Bereich markieren
            </button>
          </>
        )}
      </div>
      <div
        className="paper-bg"
        ref={scrollerRef}
        onMouseUp={() => {
          if (onMark && !drawing && !placing) setTimeout(takeSelection, 0);
        }}
      >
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
                  notes={withNotes ? notesOn(i) : undefined}
                  onOpenNote={onOpenComment}
                  flash={flash?.page === i ? flash : null}
                  drawing={drawing}
                  onDrawn={(r) => {
                    setDrawing(false);
                    onMark?.({ quote: "", area: { page: i, rects: [r] } });
                  }}
                  placing={!!placing}
                  onPlaced={(x, y) => {
                    if (!placing) return;
                    setStampEdit({ page: i, x, y, date: placing.date, name: placing.name });
                    setPlacing(null);
                  }}
                />
              ))}
            </div>
          )
        )}
        {picked && (
          <button
            type="button"
            className="pdf-comment-pick"
            style={{ left: picked.x, top: picked.y }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onMark?.({ quote: picked.quote, area: picked.area });
              setPicked(null);
              window.getSelection()?.removeAllRanges();
            }}
          >
            <MessageSquarePlus size={14} /> Kommentieren
          </button>
        )}
      </div>
      {stampEdit && (
        <StampDialog
          key={`${stampEdit.page}:${stampEdit.x}:${stampEdit.y}`}
          date={stampEdit.date}
          name={stampEdit.name}
          existing={stampEdit === stamped}
          busy={stamping}
          onSave={(date, name) => void writeStamp({ ...stampEdit, date, name })}
          onMove={(date, name) => {
            setStampEdit(null);
            setPlacing({ date, name });
          }}
          onRemove={() => void takeOffStamp()}
          onCancel={() => setStampEdit(null)}
        />
      )}
    </div>
  );
}
