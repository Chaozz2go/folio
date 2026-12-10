import { useEffect, useState } from "react";
import { loadBook, scanShelf } from "../api/shelf";
import type { Book, BookSummary } from "../api/types";
import "../ui/dialog.css";
import { useDialogOverlay } from "../ui/useDialogOverlay";

interface Props {
  /** The system the runbook is for. */
  system: string;
  /** A book that already holds runbooks: chosen first. */
  preferBookId?: string;
  onCancel(): void;
  onCreate(chapterId: string, title: string): void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Where a new runbook goes: title, book and chapter (incident books are not offered). */
export function NewRunbookDialog({ system, preferBookId, onCancel, onCreate }: Props) {
  const [title, setTitle] = useState(system);
  const [books, setBooks] = useState<BookSummary[] | null>(null);
  const [bookId, setBookId] = useState("");
  const [book, setBook] = useState<Book | null>(null);
  const [chapterId, setChapterId] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    scanShelf().then(
      (all) => {
        const usable = all.filter((b) => b.kind !== "incident");
        setBooks(usable);
        setBookId(usable.find((b) => b.id === preferBookId)?.id ?? usable[0]?.id ?? "");
      },
      (e) => setError(errText(e)),
    );
  }, [preferBookId]);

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

  const ok = !!chapterId && !!title.trim();
  const overlay = useDialogOverlay(onCancel);
  return (
    <div {...overlay}>
      <div
        className="dialog move-dialog"
        role="dialog"
        aria-label="Neues Runbook"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
      >
        <h2>Runbook für {system} anlegen</h2>
        <p className="dialog-hint">
          Eine neue Seite mit Prüfschritten und Wiederherstellung zum Ausfüllen. Sie erscheint danach bei jedem Incident mit „{system}“.
        </p>
        {error && (
          <p className="dialog-detail" role="alert">
            {error}
          </p>
        )}
        <label className="field">
          <span>Titel</span>
          <input aria-label="Titel des Runbooks" value={title} autoFocus onChange={(e) => setTitle(e.target.value)} />
        </label>
        {books && books.length === 0 && <p>Es gibt noch kein Buch für Anleitungen. Lege zuerst eines an, zum Beispiel „IT-Handbuch“.</p>}
        {books && books.length > 0 && (
          <>
            <label className="field">
              <span>Im Buch</span>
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
          </>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="button" disabled={!ok} onClick={() => onCreate(chapterId, title.trim())}>
            Anlegen und öffnen
          </button>
        </div>
      </div>
    </div>
  );
}
