import type { Book } from "../api/types";
import { AkteView } from "../akte/AkteView";
import { HefteView, type Incoming } from "../hefte/HefteView";
import { IncidentBoard } from "../incident/IncidentBoard";
import { allPages } from "./bookViewUtil";

/**
 * What a book shows while no page is open: an Akte its documents, Hefte their covers,
 * an incident book its incidents; an old Akten folder offers to become Akten.
 */
export function BookOverview({
  book,
  bookId,
  adoptable,
  akteRev,
  akteNew,
  heftDrop,
  shelf,
  onOpenPage,
  onIncidentCreated,
  onAdopt,
  onReload,
  onHeftDropTaken,
  onError,
}: {
  book: Book | null;
  bookId: string;
  /** How many folders of an old Akten folder could become Akten; null while asking. */
  adoptable: number | null;
  /** Counts up when files were dropped into the Akte (its view starts afresh). */
  akteRev: number;
  /** The files just dropped into the Akte. */
  akteNew: string[] | null;
  /** Issues dropped on the book, for the covers to take in. */
  heftDrop: Incoming[] | null;
  shelf: string;
  onOpenPage: (id: string) => void;
  onIncidentCreated: (id: string) => void;
  onAdopt: () => void;
  onReload: () => Promise<Book | null>;
  onHeftDropTaken: () => void;
  onError: (message: string) => void;
}) {
  const kind = book?.summary.kind;
  return (
    <>
      {kind === "akte" && book && (
        <AkteView
          key={`${bookId}|${akteRev}`}
          bookId={bookId}
          title={book.summary.title}
          stack={akteNew}
          onOpenPage={onOpenPage}
          onError={onError}
        />
      )}
      {kind === "hefte" && book && (
        <HefteView
          book={book}
          shelf={shelf}
          onOpenPage={onOpenPage}
          onChanged={onReload}
          onError={onError}
          incoming={heftDrop}
          onIncomingTaken={onHeftDropTaken}
        />
      )}
      {(adoptable ?? 0) > 0 && (
        <div className="book-placeholder book-adopt">
          <p>
            Dieser Ordner enthält {adoptable} Unterordner mit Dateien. Sollen daraus Akten werden? Die Dateien bleiben, wo sie sind, und
            stehen danach unter „Noch zuzuordnen“.
          </p>
          <button type="button" onClick={onAdopt}>
            Als Akten übernehmen
          </button>
        </div>
      )}
      {kind === "incident" && book && (
        <IncidentBoard bookId={bookId} title={book.summary.title} onOpen={onOpenPage} onCreated={onIncidentCreated} onError={onError} />
      )}
      {book && kind !== "incident" && kind !== "akte" && kind !== "hefte" && adoptable === 0 && allPages(book).length === 0 && (
        <div className="book-placeholder">Dieses Buch hat noch keine Seiten.</div>
      )}
    </>
  );
}
