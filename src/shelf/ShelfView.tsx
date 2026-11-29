import { useCallback, useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useApp, useShelfChanged } from "../state/AppState";
import {
  bookAbsPath,
  createBook,
  deleteEntry,
  removeCover,
  scanShelf,
  setCover,
  updateBook,
} from "../api/shelf";
import type { BookSummary } from "../api/types";
import { BookCover } from "./BookCover";
import { BookMenu } from "./BookMenu";
import { NewBookDialog } from "./NewBookDialog";
import "./shelf.css";

type Dialog =
  | { kind: "new" }
  | { kind: "rename"; book: BookSummary }
  | { kind: "delete"; book: BookSummary };

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ShelfView() {
  const { shelfPath, openBook, setShelfPath } = useApp();
  const [books, setBooks] = useState<BookSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ book: BookSummary; x: number; y: number } | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [coverStamp, setCoverStamp] = useState<number | undefined>(undefined);

  const refresh = useCallback(async () => {
    try {
      setBooks(await scanShelf());
    } catch (e) {
      setError(errText(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useShelfChanged(() => void refresh());

  /** Runs an API action and shows its error in the banner. */
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setError(errText(e));
    }
  }

  const replaceBook = (oldId: string, updated: BookSummary) =>
    setBooks((bs) => bs.map((b) => (b.id === oldId ? updated : b)));

  async function changeFolder() {
    await run(async () => {
      const chosen = await open({ directory: true });
      if (typeof chosen === "string") await setShelfPath(chosen);
    });
  }

  async function changeCover(book: BookSummary) {
    await run(async () => {
      const chosen = await open({
        filters: [{ name: "Bilder", extensions: ["jpg", "jpeg", "png", "webp"] }],
      });
      if (typeof chosen !== "string") return;
      const updated = await setCover(book.id, chosen);
      setCoverStamp(Date.now());
      replaceBook(book.id, updated);
    });
  }

  const menuBook = menu?.book;

  return (
    <div className="shelf">
      {error && (
        <div className="shelf-error" role="alert">
          <span>{error}</span>
          <button type="button" aria-label="Meldung schließen" onClick={() => setError(null)}>
            ×
          </button>
        </div>
      )}
      <header className="shelf-header">
        <h1>Mein Regal</h1>
        <div className="shelf-header-actions">
          <button
            type="button"
            className="shelf-search"
            onClick={() => window.dispatchEvent(new CustomEvent("buchapp:open-search"))}
          >
            🔍 Alles durchsuchen…
          </button>
          <button type="button" onClick={changeFolder}>
            Regal-Ordner ändern…
          </button>
        </div>
      </header>
      <div className="shelf-grid">
        {books.map((b) => (
          <button
            key={b.id}
            type="button"
            className="shelf-book"
            onClick={() => openBook(b.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ book: b, x: e.clientX, y: e.clientY });
            }}
          >
            <BookCover book={b} size="large" version={coverStamp} />
          </button>
        ))}
        <button
          type="button"
          className="shelf-add"
          aria-label="Neues Buch"
          onClick={() => setDialog({ kind: "new" })}
        >
          +
        </button>
      </div>

      {menu && menuBook && (
        <BookMenu
          x={menu.x}
          y={menu.y}
          hasCover={!!menuBook.cover}
          onClose={() => setMenu(null)}
          onRename={() => setDialog({ kind: "rename", book: menuBook })}
          onChangeCover={() => void changeCover(menuBook)}
          onRemoveCover={() =>
            void run(async () => replaceBook(menuBook.id, await removeCover(menuBook.id)))
          }
          onColor={(c) =>
            void run(async () => replaceBook(menuBook.id, await updateBook(menuBook.id, null, c)))
          }
          onReveal={() =>
            void run(async () => {
              if (shelfPath) await revealItemInDir(bookAbsPath(shelfPath, menuBook.id));
            })
          }
          onDelete={() => setDialog({ kind: "delete", book: menuBook })}
        />
      )}

      {dialog?.kind === "new" && (
        <NewBookDialog
          heading="Neues Buch"
          submitLabel="Anlegen"
          onCancel={() => setDialog(null)}
          onSubmit={(title) => {
            setDialog(null);
            void run(async () => {
              const created = await createBook(title);
              setBooks((bs) => [...bs, created]);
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
            void run(async () => replaceBook(book.id, await updateBook(book.id, title, null)));
          }}
        />
      )}
      {dialog?.kind === "delete" && (
        <div className="shelf-overlay" onClick={() => setDialog(null)}>
          <div
            className="shelf-dialog"
            role="dialog"
            aria-label="Buch löschen"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === "Escape" && setDialog(null)}
          >
            <p>{`„${dialog.book.title}“ in den Papierkorb verschieben?`}</p>
            <div className="shelf-dialog-actions">
              <button type="button" autoFocus onClick={() => setDialog(null)}>
                Abbrechen
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  const book = dialog.book;
                  setDialog(null);
                  void run(async () => {
                    await deleteEntry(book.id);
                    setBooks((bs) => bs.filter((b) => b.id !== book.id));
                  });
                }}
              >
                In den Papierkorb
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
