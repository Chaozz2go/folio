import { useEffect, useState } from "react";
import { loadBook, loadBookIn, scanArea, scanShelf } from "../api/shelf";
import type { Area, Book, BookSummary } from "../api/types";
import { useAppMaybe } from "../state/AppState";
import "../ui/dialog.css";
import { useDialogOverlay } from "../ui/useDialogOverlay";

interface Props {
  /** The book the page is in now (not offered). */
  fromBookId: string;
  pageTitle: string;
  onCancel(): void;
  /** `area`: set when the page goes to the other area (own books / team). */
  onMove(targetChapterId: string, area: Area | null): void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Picks the book and chapter a page moves to. */
export function MoveToBookDialog({ fromBookId, pageTitle, onCancel, onMove }: Props) {
  const team = useAppMaybe()?.team;
  const here: Area = team?.area ?? "privat";
  const other: Area = here === "team" ? "privat" : "team";
  const canSwitch = !!team?.teamPath && team.teamReachable;
  const [area, setArea] = useState<Area>(here);
  const elsewhere = area !== here;
  const [books, setBooks] = useState<BookSummary[] | null>(null);
  const [bookId, setBookId] = useState<string>("");
  const [book, setBook] = useState<Book | null>(null);
  const [chapterId, setChapterId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setBooks(null);
    setBook(null);
    setChapterId("");
    (elsewhere ? scanArea(area) : scanShelf()).then(
      (all) => {
        const others = elsewhere ? all : all.filter((b) => b.id !== fromBookId);
        setBooks(others);
        setBookId(others[0]?.id ?? "");
      },
      (e) => setError(errText(e)),
    );
  }, [fromBookId, area]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!bookId) return;
    let cancelled = false;
    setBook(null);
    (elsewhere ? loadBookIn(area, bookId) : loadBook(bookId)).then(
      (b) => {
        if (cancelled) return;
        setBook(b);
        setChapterId(b.chapters[0]?.id ?? "");
      },
      (e) => !cancelled && setError(errText(e)),
    );
    return () => {
      cancelled = true;
    };
  }, [bookId]); // eslint-disable-line react-hooks/exhaustive-deps

  const overlay = useDialogOverlay(onCancel);
  return (
    <div {...overlay}>
      <div
        className="dialog move-dialog"
        role="dialog"
        aria-label="In anderes Buch verschieben"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
      >
        <h2>„{pageTitle}“ verschieben</h2>
        {error && (
          <p className="dialog-detail" role="alert">
            {error}
          </p>
        )}
        {canSwitch && (
          <label className="field">
            <span>Bereich</span>
            <select aria-label="Bereich" value={area} onChange={(e) => setArea(e.target.value as Area)}>
              <option value={here}>{here === "team" ? "Team (hier)" : "Privat (hier)"}</option>
              <option value={other}>{other === "team" ? "Team" : "Privat"}</option>
            </select>
          </label>
        )}
        {books && books.length === 0 && (
          <p>{elsewhere ? "Dort gibt es noch kein Buch." : "Es gibt kein anderes Buch. Lege zuerst ein zweites Buch an."}</p>
        )}
        {books && books.length > 0 && (
          <>
            <label className="field">
              <span>In das Buch</span>
              <select aria-label="Buch" value={bookId} onChange={(e) => setBookId(e.target.value)}>
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Kapitel</span>
              <select
                aria-label="Kapitel"
                value={chapterId}
                disabled={!book || book.chapters.length === 0}
                onChange={(e) => setChapterId(e.target.value)}
              >
                {book?.chapters.map((c, i) => (
                  <option key={c.id} value={c.id}>
                    {i + 1}. {c.title}
                  </option>
                ))}
              </select>
            </label>
            {book && book.chapters.length === 0 && <p className="dialog-hint">Dieses Buch hat noch kein Kapitel.</p>}
            <p className="dialog-hint">
              {elsewhere
                ? `Die Seite verlässt ${here === "team" ? "das Team" : "deine eigenen Bücher"}; Bilder und Dateien kommen mit. Verweise anderer Seiten auf sie funktionieren danach nicht mehr.`
                : "Bilder und Dateien der Seite werden in das andere Buch kopiert, Verweise darauf angepasst."}
            </p>
          </>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="button" disabled={!chapterId} onClick={() => onMove(chapterId, elsewhere ? area : null)}>
            Verschieben
          </button>
        </div>
      </div>
    </div>
  );
}
