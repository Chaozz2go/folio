import { useCallback, useEffect, useState } from "react";
import { BookOpen, FileText, FolderClosed, RotateCcw, Trash2 } from "lucide-react";
import { emptyDeleted, listDeleted, purgeDeleted, restoreDeleted } from "../api/shelf";
import type { DeletedEntry } from "../api/types";
import { useApp, useShelfChanged } from "../state/AppState";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { relativeDay } from "../ui/time";
import { LibraryHeader } from "./LibraryPages";

/** How long the Papierkorb keeps an entry (as in the backend). */
export const KEEP_DAYS = 30;
/** From this many days left, the countdown is marked: soon gone for good. */
const SOON_DAYS = 7;
const DAY_MS = 86_400_000;

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const KIND = ["", "Buch", "Kapitel", "Seite"];
const ICON = [FileText, BookOpen, FolderClosed, FileText];

/** "Heute" → "heute" (inside a sentence; dates and "vor …" stay). */
const lowerFirst = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

/** Whole days until the Papierkorb forgets an entry deleted at `deletedMs`. */
export function daysLeft(deletedMs: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((deletedMs + KEEP_DAYS * DAY_MS - now) / DAY_MS));
}

/** The book an id belongs to (a page's id has its chapter and page behind the book). */
const bookOf = (id: string, level: number) =>
  id
    .split("/")
    .slice(0, id.split("/").length - (level - 1))
    .join("/");

/** The shelf's Papierkorb: bring deleted books, chapters and pages back, or delete them for good. */
export function BinPage({ onError }: { onError(message: string): void }) {
  const { openBook, requestLeave, team } = useApp();
  const shared = team?.area === "team";
  const [entries, setEntries] = useState<DeletedEntry[] | null>(null);
  const [ask, setAsk] = useState<DeletedEntry | "all" | null>(null);
  const [back, setBack] = useState<{ title: string; bookId: string; id: string; level: number } | null>(null);

  const load = useCallback(() => {
    listDeleted().then(
      (list) => setEntries(Array.isArray(list) ? list : []),
      (e) => onError(errText(e)),
    );
  }, [onError]);
  useEffect(load, [load]);
  useShelfChanged(load);

  const restore = async (e: DeletedEntry) => {
    try {
      const id = await restoreDeleted(e.token);
      setEntries((list) => list?.filter((x) => x.token !== e.token) ?? null);
      setBack({ title: e.title, bookId: bookOf(id, e.level), id, level: e.level });
    } catch (err) {
      onError(`„${e.title}“ konnte nicht zurückgeholt werden: ${errText(err)}`);
    }
  };

  const purge = async (which: DeletedEntry | "all") => {
    setAsk(null);
    try {
      if (which === "all") {
        await emptyDeleted();
        setEntries([]);
      } else {
        await purgeDeleted(which.token);
        setEntries((list) => list?.filter((x) => x.token !== which.token) ?? null);
      }
    } catch (err) {
      onError(errText(err));
    }
  };

  return (
    <div className="lib-page bin-page">
      <LibraryHeader
        icon={<Trash2 size={30} strokeWidth={1.4} />}
        title="Papierkorb"
        subtitle={`Gelöschte Bücher, Kapitel und Seiten bleiben ${KEEP_DAYS} Tage hier und lassen sich zurückholen. Danach entfernt Folio sie endgültig.`}
        action={
          entries && entries.length > 0 ? (
            <button type="button" className="btn-secondary bin-empty-all" onClick={() => setAsk("all")}>
              <Trash2 size={15} /> Papierkorb leeren
            </button>
          ) : undefined
        }
      />
      {back && (
        <div className="shelf-notice" role="status">
          <span>„{back.title}“ ist wieder da.</span>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => requestLeave(() => openBook(back.bookId, back.level === 3 ? back.id : undefined))}
          >
            Öffnen
          </button>
        </div>
      )}
      {entries && entries.length === 0 && <p className="bin-empty">Der Papierkorb ist leer.</p>}
      {entries && entries.length > 0 && (
        <ul className="bin-list">
          {entries.map((e) => {
            const Icon = ICON[e.level] ?? FileText;
            const left = daysLeft(e.deletedMs);
            return (
              <li key={e.token}>
                <Icon size={18} strokeWidth={1.6} aria-hidden className="bin-icon" />
                <div className="bin-text">
                  <span className="bin-title">{e.title}</span>
                  <span className="bin-meta">
                    {KIND[e.level] ?? "Eintrag"}
                    {e.place && ` aus ${e.place}`} · gelöscht {lowerFirst(relativeDay(e.deletedMs))}
                    {e.by && ` von ${e.by}`}
                  </span>
                </div>
                <span className={`bin-left${left <= SOON_DAYS ? " soon" : ""}`} title="Danach entfernt Folio den Eintrag endgültig.">
                  noch {left} {left === 1 ? "Tag" : "Tage"}
                </span>
                <button type="button" className="bin-restore" onClick={() => void restore(e)}>
                  <RotateCcw size={15} /> Zurückholen
                </button>
                <button
                  type="button"
                  className="icon-btn bin-purge"
                  aria-label="Endgültig löschen"
                  title="Endgültig löschen"
                  onClick={() => setAsk(e)}
                >
                  <Trash2 size={15} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {ask && (
        <ConfirmDialog
          label={ask === "all" ? "Papierkorb leeren" : "Endgültig löschen"}
          message={ask === "all" ? "Den ganzen Papierkorb leeren?" : `„${ask.title}“ endgültig löschen?`}
          detail={
            shared
              ? "Der Papierkorb gehört dem ganzen Team: Auch was andere gelöscht haben, ist dann für alle weg. Das lässt sich nicht rückgängig machen."
              : "Das lässt sich nicht rückgängig machen."
          }
          confirmLabel={ask === "all" ? "Leeren" : "Endgültig löschen"}
          danger
          onConfirm={() => void purge(ask)}
          onCancel={() => setAsk(null)}
        />
      )}
    </div>
  );
}
