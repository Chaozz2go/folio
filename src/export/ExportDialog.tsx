import { useState } from "react";
import { FileText, Printer } from "lucide-react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import type { Book } from "../api/types";
import { useApp } from "../state/AppState";
import type { Scope } from "./collect";
import { runExport, type Format } from "./runExport";
import "../ui/dialog.css";

interface Props {
  book: Book;
  /** The open chapter and page (in the book view); without it only the whole book is offered. */
  current?: { chapterId: string; pageId: string };
  onClose(): void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Export a book, chapter or page as PDF (print preview) or Word file. */
export function ExportDialog({ book, current, onClose }: Props) {
  const { shelfPath } = useApp();
  const chapter = current && book.chapters.find((c) => c.id === current.chapterId);
  const page = chapter?.pages.find((p) => p.id === current?.pageId);
  const options: { key: string; label: string; scope: Scope }[] = [
    { key: "book", label: `Ganzes Buch „${book.summary.title}“`, scope: { kind: "book" } },
    ...(chapter
      ? [{ key: "chapter", label: `Kapitel „${chapter.title}“`, scope: { kind: "chapter", chapterId: chapter.id } as Scope }]
      : []),
    ...(page ? [{ key: "page", label: `Seite „${page.title}“`, scope: { kind: "page", pageId: page.id } as Scope }] : []),
  ];
  const [choice, setChoice] = useState("book");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  async function go(format: Format) {
    const scope = options.find((o) => o.key === choice)!.scope;
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const path = await runExport(format, book, scope, shelfPath ?? "");
      if (format === "pdf") onClose();
      else if (path) setSaved(path);
    } catch (e) {
      setError(`Export fehlgeschlagen: ${errText(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog export-dialog"
        role="dialog"
        aria-label="Exportieren"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <h2>Exportieren</h2>
        {options.length > 1 && (
          <fieldset className="export-scope">
            <legend>Was?</legend>
            {options.map((o) => (
              <label key={o.key}>
                <input
                  type="radio"
                  name="export-scope"
                  checked={choice === o.key}
                  onChange={() => setChoice(o.key)}
                />
                {o.label}
              </label>
            ))}
          </fieldset>
        )}
        {options.length === 1 && <p>{options[0].label}</p>}
        <p className="export-hint">
          PDF öffnet die Druckvorschau: dort „Als PDF speichern“ wählen oder direkt drucken. Musik und
          Videos erscheinen als kurzer Hinweis mit ihrem Namen.
        </p>
        {error && (
          <p className="history-error" role="alert">
            {error}
          </p>
        )}
        {saved && (
          <p className="export-saved" role="status">
            Gespeichert: {saved.split(/[\\/]/).pop()}{" "}
            <button type="button" onClick={() => void revealItemInDir(saved)}>
              Im Ordner zeigen
            </button>
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Schließen
          </button>
          <button type="button" disabled={busy} onClick={() => void go("pdf")}>
            <Printer size={16} /> Als PDF / Drucken…
          </button>
          <button type="button" disabled={busy} onClick={() => void go("word")}>
            <FileText size={16} /> Als Word…
          </button>
        </div>
        {busy && <p className="history-hint">Wird erstellt…</p>}
      </div>
    </div>
  );
}
