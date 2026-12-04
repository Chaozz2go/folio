import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, List } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { fetchPdfBytes } from "../pdf/backgroundExtract";
import { loadPosition, savePosition } from "../hefte/readingState";
import { openEpub, type EpubHandle, type Located, type TocItem } from "./foliate";
import "./epub.css";

const SIZE_KEY = "folio.epub.schrift";
const MIN_SIZE = 70;
const MAX_SIZE = 200;
const STEP = 10;

function loadSize(): number {
  try {
    const n = Number(localStorage.getItem(SIZE_KEY));
    return n >= MIN_SIZE && n <= MAX_SIZE ? n : 100;
  } catch {
    return 100;
  }
}

/** The app's colours, so the book's pages look like Folio's (light or dark). */
function colours() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return { color: v("--c-text", "#222"), background: v("--c-surface", "#fffdf8"), link: v("--c-link", "#2f5d4a") };
}

interface Props {
  pageId: string;
  title: string;
  /** The shelf's folder: where the reader stopped is kept (per person). */
  shelf?: string;
  /** This half is in front: the keys turn its pages. */
  active: boolean;
  /** Turned on past the end: the next page of the book. */
  onPastEnd?(): void;
  /** Turned back before the start. */
  onBeforeStart?(): void;
  onError(message: string): void;
}

const NEXT = new Set(["ArrowRight", "PageDown"]);
const PREV = new Set(["ArrowLeft", "PageUp"]);

/** An EPUB, read in pages: arrows, Page Up/Down and Space turn, A−/A+ size the text. */
export function EpubView({ pageId, title, shelf, active, onPastEnd, onBeforeStart }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const handle = useRef<EpubHandle | null>(null);
  const [toc, setToc] = useState<TocItem[]>([]);
  const [where, setWhere] = useState<Located | null>(null);
  const [failed, setFailed] = useState(false);
  const [size, setSize] = useState(loadSize);
  const [tocOpen, setTocOpen] = useState(false);

  const sizeRef = useRef(size);
  sizeRef.current = size;
  const edges = useRef({ onPastEnd, onBeforeStart, active });
  edges.current = { onPastEnd, onBeforeStart, active };

  const turn = async (dir: 1 | -1) => {
    const h = handle.current;
    if (!h) return;
    if (dir > 0) {
      if (h.atEnd()) edges.current.onPastEnd?.();
      else await h.next();
    } else if (h.atStart()) edges.current.onBeforeStart?.();
    else await h.prev();
  };
  const turnRef = useRef(turn);
  turnRef.current = turn;

  /** A key, in the app or inside the book's frame. */
  const onKey = (e: KeyboardEvent) => {
    if (!edges.current.active || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target instanceof HTMLElement ? e.target : null;
    if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
    if (document.querySelector(".dialog-overlay, [role=dialog]")) return;
    const dir = NEXT.has(e.key) || (e.key === " " && !e.shiftKey) ? 1 : PREV.has(e.key) || (e.key === " " && e.shiftKey) ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    if (e.repeat && ((dir > 0 && handle.current?.atEnd()) || (dir < 0 && handle.current?.atStart()))) return;
    void turnRef.current(dir);
  };
  const keyRef = useRef(onKey);
  keyRef.current = onKey;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false;
    let opened: EpubHandle | null = null;
    setFailed(false);
    setWhere(null);
    void (async () => {
      try {
        const bytes = await fetchPdfBytes(pageId);
        if (gone) return;
        const file = new File([bytes], pageId.split("/").pop() ?? "buch.epub", { type: "application/epub+zip" });
        opened = await openEpub(el, file, {
          at: shelf ? (loadPosition(shelf, pageId)?.cfi ?? null) : null,
          onRelocate: (l) => {
            setWhere(l);
            if (shelf) savePosition(shelf, pageId, { cfi: l.cfi, fraction: l.fraction });
          },
          onWheel: (e) => wheelRef.current(e),
          onExternalLink: (href) => void Promise.resolve(openUrl(href)).catch(() => {}),
          onKey: (e) => {
            // Full screen listens on the app's window, which does not hear keys in the frame.
            if (e.key === "F11" || e.key === "Escape") {
              e.preventDefault();
              window.dispatchEvent(new KeyboardEvent("keydown", { key: e.key, bubbles: true, cancelable: true }));
              return;
            }
            keyRef.current(e);
          },
        });
        if (gone) {
          opened.destroy();
          return;
        }
        handle.current = opened;
        setToc(opened.toc);
        opened.setStyle({ fontSize: sizeRef.current, ...colours() });
      } catch (e) {
        console.error(`EPUB ${pageId} ließ sich nicht öffnen`, e);
        if (!gone) setFailed(true);
      }
    })();
    return () => {
      gone = true;
      handle.current = null;
      opened?.destroy();
    };
  }, [pageId, shelf]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const resize = (delta: number) => {
    const next = Math.min(MAX_SIZE, Math.max(MIN_SIZE, size + delta));
    setSize(next);
    try {
      localStorage.setItem(SIZE_KEY, String(next));
    } catch {
      // only a convenience
    }
    handle.current?.setStyle({ fontSize: next, ...colours() });
  };

  // Ctrl + mouse wheel sizes the text, over the toolbar as over the book's frame.
  const onWheel = (e: WheelEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.deltaY === 0) return;
    e.preventDefault();
    resize(e.deltaY < 0 ? STEP : -STEP);
  };
  const wheelRef = useRef(onWheel);
  wheelRef.current = onWheel;
  const viewRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    const w = (e: WheelEvent) => wheelRef.current(e);
    el.addEventListener("wheel", w, { passive: false });
    return () => el.removeEventListener("wheel", w);
  }, []);

  const tocList = (items: TocItem[], depth = 0) => (
    <ul className={depth ? "epub-toc-sub" : "epub-toc-list"}>
      {items.map((it) => (
        <li key={`${it.href}|${it.label}`}>
          <button
            type="button"
            onClick={() => {
              setTocOpen(false);
              void handle.current?.goTo(it.href);
            }}
          >
            {it.label.trim()}
          </button>
          {it.subitems?.length ? tocList(it.subitems, depth + 1) : null}
        </li>
      ))}
    </ul>
  );

  return (
    <div className="epub-view" ref={viewRef}>
      <div className="toolbar">
        <button
          type="button"
          className="tb-btn"
          aria-expanded={tocOpen}
          disabled={!toc.length}
          onClick={() => setTocOpen((o) => !o)}
        >
          <List size={15} />
          Inhalt
        </button>
        <span className="tb-sep" />
        <button type="button" className="tb-btn" aria-label="Schrift kleiner" disabled={size <= MIN_SIZE} onClick={() => resize(-STEP)}>
          A−
        </button>
        <span className="pdf-zoom">{size} %</span>
        <button type="button" className="tb-btn" aria-label="Schrift größer" disabled={size >= MAX_SIZE} onClick={() => resize(STEP)}>
          A+
        </button>
        <span className="tb-sep" />
        <span className="epub-chapter" title={where?.chapter}>
          {where?.chapter ?? title}
        </span>
        <span className="epub-progress">{where ? `${Math.round(where.fraction * 100)} %` : ""}</span>
      </div>
      {tocOpen && (
        <nav className="epub-toc" aria-label="Inhaltsverzeichnis">
          {tocList(toc)}
        </nav>
      )}
      <div className="epub-stage">
        <button type="button" className="epub-edge prev" aria-label="Vorige Seite" onClick={() => void turn(-1)}>
          <ChevronLeft size={22} />
        </button>
        {failed ? <div className="pdf-error">E-Book konnte nicht angezeigt werden.</div> : <div ref={box} className="epub-box" />}
        <button type="button" className="epub-edge next" aria-label="Nächste Seite" onClick={() => void turn(1)}>
          <ChevronRight size={22} />
        </button>
      </div>
    </div>
  );
}
