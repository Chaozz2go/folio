import type { Dispatch, SetStateAction } from "react";
import type { BookSummary, DocList } from "../api/types";
import {
  createAkte,
  createBook,
  createHefte,
  createIncidentBook,
  createLogbook,
  createRegal,
  deleteEntry,
  moveBookToArea,
  removeCover,
  removeRegal,
  renameRegal,
  setBookStyle,
  setRegal,
  updateBook,
} from "../api/shelf";
import { useApp } from "../state/AppState";
import { ExportDialog } from "../export/ExportDialog";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { runBackgroundExtraction } from "../pdf/backgroundExtract";
import type { useOfferUndo } from "../ui/Undo";
import { BookStyleDialog } from "./BookStyleDialog";
import { NewBookDialog } from "./NewBookDialog";
import { RegalDialog } from "./RegalDialog";
import type { Dialog } from "./shelfModel";

/** The dialogs of the shelf: new book or Regal, rename, style, move, delete … */
export function ShelfDialogs({
  dialog,
  setDialog,
  run,
  docLists,
  regale,
  regalFilter,
  setFilter,
  setBooks,
  replaceBook,
  bookMoved,
  refresh,
  shelve,
  offerUndo,
  setError,
}: {
  dialog: Dialog | null;
  setDialog: (dialog: Dialog | null) => void;
  /** Runs an API action and shows its error in the banner. */
  run: (fn: () => Promise<void>) => Promise<void>;
  docLists: DocList[];
  regale: string[];
  regalFilter: string;
  setFilter: (filter: string) => void;
  setBooks: Dispatch<SetStateAction<BookSummary[]>>;
  replaceBook: (oldId: string, updated: BookSummary) => void;
  /** A book's folder moved: recent pages and open tabs follow it. */
  bookMoved: (from: string, to: string) => void;
  refresh: () => Promise<void>;
  /** Puts every book without a Regal folder into one. */
  shelve: () => void;
  offerUndo: ReturnType<typeof useOfferUndo>;
  setError: (message: string) => void;
}) {
  const { openBook, setShelfPath, team, closeBookTabs } = useApp();
  return (
    <>
      {dialog?.kind === "export" && <ExportDialog book={dialog.book} onClose={() => setDialog(null)} />}
      {dialog?.kind === "new" && (
        <NewBookDialog
          heading="Neues Buch"
          submitLabel="Anlegen"
          offerKinds
          initialKind={dialog.bookKind}
          docLists={docLists}
          regale={regale}
          initialRegal={dialog.regal}
          onCancel={() => setDialog(null)}
          onSubmit={(title, kind, list, targetRegal) => {
            setDialog(null);
            void run(async () => {
              const created =
                kind === "incident"
                  ? await createIncidentBook(title, targetRegal)
                  : kind === "akte"
                    ? await createAkte(title, targetRegal, list)
                    : kind === "logbuch"
                      ? await createLogbook(title, targetRegal)
                      : kind === "hefte"
                        ? await createHefte(title, targetRegal)
                        : await createBook(title, targetRegal);
              setBooks((bs) => [...bs, created]);
              // A new book comes with an empty first page: start writing right away.
              openBook(created.id);
            });
          }}
        />
      )}
      {dialog?.kind === "programFolder" && (
        <ConfirmDialog
          label="Programmordner"
          message="Dieser Ordner ist der Programmordner von Folio. Bücher und Programmdateien würden sich dort mischen."
          detail={`Besser ist ein eigener Unterordner: ${dialog.sub}`}
          confirmLabel="Unterordner „Bücherregal“ nehmen"
          alternativeLabel="Trotzdem diesen Ordner"
          onConfirm={() => {
            const sub = dialog.sub;
            setDialog(null);
            void run(async () => {
              setFilter("");
              await setShelfPath(sub);
            });
          }}
          onAlternative={() => {
            const chosen = dialog.chosen;
            setDialog(null);
            void run(async () => {
              setFilter("");
              await setShelfPath(chosen);
            });
          }}
          onCancel={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "createRegal" && (
        <NewBookDialog
          heading="Regal erstellen"
          submitLabel="Erstellen"
          onCancel={() => setDialog(null)}
          onSubmit={(name) => {
            setDialog(null);
            void run(async () => {
              await createRegal(name);
              await refresh();
            });
          }}
        />
      )}
      {dialog?.kind === "rename" && (
        <NewBookDialog
          heading="Buch umbenennen"
          submitLabel="Umbenennen"
          initialValue={dialog.book.title}
          onCancel={() => setDialog(null)}
          onSubmit={(title) => {
            const book = dialog.book;
            setDialog(null);
            void run(async () => {
              const renamed = await updateBook(book.id, title, null);
              replaceBook(book.id, renamed);
              if (renamed.id !== book.id) bookMoved(book.id, renamed.id);
              // A new folder name changes every page id, the key of the stored PDF text.
              void runBackgroundExtraction();
            });
          }}
        />
      )}
      {dialog?.kind === "style" && (
        <BookStyleDialog
          book={dialog.book}
          onCancel={() => setDialog(null)}
          onSubmit={(subtitle, icon, color) => {
            const book = dialog.book;
            setDialog(null);
            void run(async () => {
              if (color) await updateBook(book.id, null, color);
              replaceBook(book.id, await setBookStyle(book.id, subtitle || null, icon));
            });
          }}
        />
      )}
      {dialog?.kind === "regal" && (
        <RegalDialog
          bookTitle={dialog.book.title}
          current={dialog.book.regal}
          regale={regale}
          onCancel={() => setDialog(null)}
          onPick={(regal) => {
            const book = dialog.book;
            setDialog(null);
            void run(async () => {
              const moved = await setRegal(book.id, regal);
              replaceBook(book.id, moved);
              bookMoved(book.id, moved.id);
              await refresh();
            });
          }}
        />
      )}
      {dialog?.kind === "renameRegal" && (
        <NewBookDialog
          heading="Regal umbenennen"
          submitLabel="Umbenennen"
          initialValue={dialog.regal}
          onCancel={() => setDialog(null)}
          onSubmit={(name) => {
            const old = dialog.regal;
            setFilter("");
            setDialog(null);
            void run(async () => {
              const changed = await renameRegal(old, name);
              for (const b of changed ?? []) {
                const folder = b.id.split("/").pop() ?? b.id;
                if (b.regalFolder) bookMoved(`${old}/${folder}`, b.id);
              }
              await refresh();
            });
          }}
        />
      )}
      {dialog?.kind === "removeRegal" && (
        <ConfirmDialog
          label="Regal entfernen"
          message={`Das leere Regal „${dialog.regal}“ entfernen?`}
          detail="Der Ordner wird gelöscht; Bücher sind keine darin."
          confirmLabel="Entfernen"
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            const regal = dialog.regal;
            setDialog(null);
            void run(async () => {
              await removeRegal(regal);
              if (regalFilter === regal) setFilter("");
              await refresh();
            });
          }}
        />
      )}
      {dialog?.kind === "removeCover" && (
        <ConfirmDialog
          label="Cover entfernen"
          message={`Das Titelbild von „${dialog.book.title}“ entfernen?`}
          detail="Das Buch zeigt dann wieder sein Motiv."
          confirmLabel="Entfernen"
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            const book = dialog.book;
            setDialog(null);
            void run(async () => replaceBook(book.id, await removeCover(book.id)));
          }}
        />
      )}
      {dialog?.kind === "shelveTeam" && (
        <ConfirmDialog
          label="Bücher in Regale einordnen"
          message="Die Bücher im Team-Ordner in Regale einordnen? Das ändert die Ordner für das ganze Team."
          detail="Bücher ohne Regal kommen nach „Allgemein“, Bücher mit alter Regal-Markierung in ihr Regal; Verweise passt Folio an. Wer gerade eine Seite offen hat, sollte sie vorher schließen, und alle sollten Folio 0.16 oder neuer benutzen."
          confirmLabel="Einordnen"
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null);
            shelve();
          }}
        />
      )}
      {dialog?.kind === "moveArea" && (
        <ConfirmDialog
          label={team?.area === "team" ? "In Privat verschieben" : "Ins Team verschieben"}
          message={
            team?.area === "team"
              ? `„${dialog.book.title}“ zu deinen eigenen Büchern holen? Die anderen sehen es dann nicht mehr.`
              : `„${dialog.book.title}“ ins Team verschieben? Dann sehen und bearbeiten es alle mit Zugriff auf den Team-Ordner.`
          }
          detail="Verweise aus anderen Büchern auf dieses Buch funktionieren danach nicht mehr."
          confirmLabel="Verschieben"
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            const book = dialog.book;
            setDialog(null);
            void run(async () => {
              await moveBookToArea(book.id, team?.area === "team" ? "privat" : "team");
              setBooks((bs) => bs.filter((b) => b.id !== book.id));
              closeBookTabs?.(book.id);
            });
          }}
        />
      )}
      {dialog?.kind === "delete" && (
        <ConfirmDialog
          label="Buch löschen"
          message={`„${dialog.book.title}“ in den Papierkorb verschieben?`}
          confirmLabel="In den Papierkorb"
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            const book = dialog.book;
            setDialog(null);
            void run(async () => {
              const token = await deleteEntry(book.id);
              setBooks((bs) => bs.filter((b) => b.id !== book.id));
              closeBookTabs?.(book.id);
              offerUndo({
                token,
                message: `„${book.title}“ gelöscht`,
                onRestored: () => void refresh(),
                onError: setError,
              });
            });
          }}
        />
      )}
    </>
  );
}
