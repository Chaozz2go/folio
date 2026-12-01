import { useEffect, useState } from "react";
import { loadBook, scanShelf } from "../api/shelf";
import type { Book, BookSummary } from "../api/types";
import "../ui/dialog.css";

interface Props {
  /** The book the page is in now (not offered). */
  fromBookId: string;
  pageTitle: string;
  onCancel(): void;
  onMove(targetChapterId: string): void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Picks the book and chapter a page moves to. */
export function MoveToBookDialog({ fromBookId, pageTitle, onCancel, onMove }: Props) {
  const [books, setBooks] = useState<BookSummary[] | null>(null);
  const [bookId, setBookId] = useState<string>("");
  const [book, setBook] = useState<Book | null>(null);
  const [chapterId, setChapterId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    scanShelf().then(
      (all) => {
        const others = all.filter((b) => b.id !== fromBookId);
        setBooks(others);
        setBookId(others[0]?.id ?? "");
      },
      (e) => setError(errText(e)),
    );
  }, [fromBookId]);

  useEffect(() => {
    if (!bookId) return;
    let cancelled = false;
    setBook(null);
    loadBook(bookId).then(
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
  }, [bookId]);

  return (
    <div className="dialog-overlay" onClick={onCancel}>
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
        {books && books.length === 0 && <p>Es gibt kein anderes Buch. Lege zuerst ein zweites Buch an.</p>}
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
            <p className="dialog-hint">Bilder und Dateien der Seite werden in das andere Buch kopiert, Verweise darauf angepasst.</p>
          </>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="button" disabled={!chapterId} onClick={() => onMove(chapterId)}>
            Verschieben
          </button>
        </div>
      </div>
    </div>
  );
}
