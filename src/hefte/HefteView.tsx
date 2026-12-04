import { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, FilePlus2, X } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import type { Book, Page } from "../api/types";
import { fileUrl, heftCovers, importHeft, importHeftBytes, saveHeftCover } from "../api/shelf";
import { fetchPdfBytes, runBackgroundExtraction } from "../pdf/backgroundExtract";
import { renderPdfCover, scaleCover } from "./cover";
import { epubCover } from "../epub/foliate";
import { loadPosition } from "./readingState";
import "./hefte.css";

/** File types a Hefte book takes. */
export const HEFT_EXTENSIONS = ["pdf", "epub"];
const takes = (name: string) => HEFT_EXTENSIONS.includes(name.split(".").pop()?.toLowerCase() ?? "");

/** Makes the cover picture of an issue (its kind decides how). */
export type CoverMaker = (page: Page) => Promise<Uint8Array>;
const pdfCover: CoverMaker = async (page) => renderPdfCover(await fetchPdfBytes(page.id));
/** An EPUB's own cover picture; without one the card shows the title. */
const epubCoverMaker: CoverMaker = async (page) => {
  const cover = await epubCover(new Blob([await fetchPdfBytes(page.id)]));
  if (!cover) throw new Error("Das E-Book bringt kein Titelbild mit.");
  return scaleCover(cover);
};

/** One file to take in: dropped (bytes) or picked in the dialog (path). */
export type Incoming = { name: string; bytes: () => Promise<Uint8Array> } | { name: string; path: string };

interface Props {
  book: Book;
  /** The shelf's folder (reading positions are kept per shelf). */
  shelf: string;
  onOpenPage(pageId: string): void;
  /** Issues came in: the book is read again. */
  onChanged(): unknown;
  onError(message: string): void;
  /** Files dropped on the book elsewhere (an open issue): taken in here. */
  incoming?: Incoming[] | null;
  onIncomingTaken?(): void;
  /** How to make a cover for other kinds than PDF (EPUB). */
  coverFor?(page: Page): CoverMaker | null;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** "„x“ ist schon im Buch." → "schon im Buch" */
const reason = (e: unknown) => {
  const t = errText(e);
  if (/schon im Buch/i.test(t)) return "schon im Buch";
  if (/keine PDF/i.test(t)) return "keine PDF oder EPUB";
  return t.replace(/[.]$/, "");
};
const issues = (n: number) => (n === 1 ? "1 Heft" : `${n} Hefte`);

export function HefteView({ book, shelf, onOpenPage, onChanged, onError, incoming, onIncomingTaken, coverFor }: Props) {
  const [covers, setCovers] = useState<Map<string, string | null>>(new Map());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [report, setReport] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const bookId = book.summary.id;

  const loadCovers = useCallback(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => heftCovers(bookId))
      .then(
        (list) => !cancelled && setCovers(new Map((list ?? []).map((c) => [c.pageId, c.cover]))),
        () => {},
      );
    return () => {
      cancelled = true;
    };
  }, [bookId]);
  useEffect(loadCovers, [loadCovers, book]);

  // Missing covers are made when their card comes into view, one at a time.
  const queue = useRef<Page[]>([]);
  const asked = useRef(new Set<string>());
  const working = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const makeCovers = useCallback(async () => {
    if (working.current) return;
    working.current = true;
    try {
      while (alive.current && queue.current.length) {
        const page = queue.current.shift()!;
        try {
          const make = coverFor?.(page) ?? (page.kind === "epub" ? epubCoverMaker : pdfCover);
          const path = await saveHeftCover(page.id, await make(page));
          if (alive.current) setCovers((m) => new Map(m).set(page.id, `${path}?v=${Date.now()}`));
        } catch (e) {
          console.error(`Titelbild für ${page.id} ließ sich nicht erzeugen`, e);
        }
      }
    } finally {
      working.current = false;
    }
  }, [coverFor]);
  const want = useCallback(
    (page: Page) => {
      if (asked.current.has(page.id)) return;
      asked.current.add(page.id);
      queue.current.push(page);
      void makeCovers();
    },
    [makeCovers],
  );

  // Issues come in one after the other; a drop during an import waits its turn in the same run.
  const pending = useRef<Incoming[]>([]);
  const importing = useRef(false);
  const take = useCallback(
    async (files: Incoming[]) => {
      if (!files.length) return;
      pending.current.push(...files);
      if (importing.current) {
        setProgress((p) => (p ? { ...p, total: p.total + files.filter((f) => takes(f.name)).length } : p));
        return;
      }
      importing.current = true;
      setReport(null);
      const skipped: string[] = [];
      let added = 0;
      let done = 0;
      try {
        while (pending.current.length) {
          const batch = pending.current.splice(0);
          const wanted = batch.filter((f) => {
            if (takes(f.name)) return true;
            skipped.push(`${f.name} (keine PDF oder EPUB)`);
            return false;
          });
          setProgress({ done, total: done + wanted.length + pending.current.filter((f) => takes(f.name)).length });
          for (const f of wanted) {
            try {
              if ("path" in f) await importHeft(bookId, f.path);
              else await importHeftBytes(bookId, f.name, await f.bytes());
              added++;
            } catch (e) {
              skipped.push(`${f.name} (${reason(e)})`);
            }
            done++;
            setProgress((p) => (p ? { ...p, done } : p));
          }
        }
      } finally {
        importing.current = false;
      }
      setProgress(null);
      setReport(
        `${issues(added)} übernommen` + (skipped.length ? `, ${skipped.length} übersprungen: ${skipped.join(", ")}` : "."),
      );
      if (added) {
        await onChanged();
        void runBackgroundExtraction();
      }
    },
    [bookId, onChanged],
  );

  useEffect(() => {
    if (!incoming?.length) return;
    onIncomingTaken?.();
    void take(incoming);
    // Taken once, when they arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming]);

  async function pick() {
    try {
      const chosen = await open({
        multiple: true,
        title: "Hefte hinzufügen",
        filters: [{ name: "Hefte", extensions: HEFT_EXTENSIONS }],
      });
      const paths = Array.isArray(chosen) ? chosen : typeof chosen === "string" ? [chosen] : [];
      await take(paths.map((p) => ({ name: p.split(/[\\/]/).pop() ?? p, path: p })));
    } catch (e) {
      onError(errText(e));
    }
  }

  const chapters = book.chapters.filter((c) => c.pages.some((p) => p.kind !== "markdown"));
  return (
    <section
      className={`hefte${dropping ? " dropping" : ""}`}
      aria-label={book.summary.title}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        if (!dropping) setDropping(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(e) => {
        const files = Array.from(e.dataTransfer.files ?? []);
        if (!files.length) return;
        e.preventDefault();
        setDropping(false);
        void take(files.map((f) => ({ name: f.name, bytes: async () => new Uint8Array(await f.arrayBuffer()) })));
      }}
    >
      <header className="hefte-head">
        <h1>{book.summary.title}</h1>
        <span className="hefte-count">{issues(chapters.reduce((n, c) => n + c.pages.length, 0))}</span>
        <button type="button" className="btn-primary" disabled={!!progress} onClick={() => void pick()}>
          <FilePlus2 size={16} />
          Hefte hinzufügen …
        </button>
      </header>
      {(progress || report) && (
        <div className="hefte-status" role="status">
          {progress ? (
            <>
              <span>
                Übernehme {progress.done + (progress.done < progress.total ? 1 : 0)} von {progress.total} Heften …
              </span>
              <span className="hefte-status-bar">
                <span style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
              </span>
            </>
          ) : (
            <>
              <span>{report}</span>
              <button type="button" className="icon-btn" aria-label="Meldung schließen" onClick={() => setReport(null)}>
                <X size={15} />
              </button>
            </>
          )}
        </div>
      )}
      {chapters.length === 0 ? (
        <div className="hefte-empty">
          <BookOpen size={34} strokeWidth={1.3} />
          <p>Noch keine Hefte. PDFs oder EPUBs hierher ziehen oder über „Hefte hinzufügen …“ auswählen.</p>
          <p className="hefte-hint">Folio sortiert sie nach dem Jahr im Dateinamen, z. B. „ct.25.03.pdf“ → 2025.</p>
        </div>
      ) : (
        chapters.map((c) => (
          <section key={c.id} className="hefte-year" aria-label={c.title}>
            <h2>{c.title}</h2>
            <div className="hefte-grid">
              {c.pages
                .filter((p) => p.kind !== "markdown")
                .map((p) => (
                  <HeftCard
                    key={p.id}
                    page={p}
                    cover={covers.get(p.id) ?? null}
                    known={covers.has(p.id)}
                    read={loadPosition(shelf, p.id)?.fraction ?? 0}
                    onOpen={() => onOpenPage(p.id)}
                    onSeen={want}
                  />
                ))}
            </div>
          </section>
        ))
      )}
      {dropping && <div className="hefte-drop">Hefte hier ablegen – Folio sortiert sie nach Jahr ein.</div>}
    </section>
  );
}

/** A cover's path, with a "?v=…" a new picture got so the old one is not shown from the cache. */
function coverSrc(cover: string): string {
  const [path, version] = cover.split("?");
  return fileUrl(path) + (version ? `?${version}` : "");
}

function HeftCard({
  page,
  cover,
  known,
  read,
  onOpen,
  onSeen,
}: {
  page: Page;
  cover: string | null;
  /** The answer about the covers is in (a missing one may be made). */
  known: boolean;
  read: number;
  onOpen(): void;
  onSeen(page: Page): void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const seenRef = useRef(onSeen);
  seenRef.current = onSeen;
  useEffect(() => {
    const el = ref.current;
    if (!el || cover || !known) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          seenRef.current(page);
        }
      },
      { rootMargin: "300px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [cover, known, page]);
  const percent = Math.round(read * 100);
  return (
    <button type="button" ref={ref} className="heft-card" aria-label={page.title} title={page.title} onClick={onOpen}>
      <span className="heft-cover">
        {cover ? (
          <img src={coverSrc(cover)} alt="" loading="lazy" />
        ) : (
          <span className="heft-cover-blank">{page.title}</span>
        )}
        {percent > 0 && (
          <span className="heft-read" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Gelesen">
            <span style={{ width: `${percent}%` }} />
          </span>
        )}
      </span>
      <span className="heft-title">{page.title}</span>
    </button>
  );
}
