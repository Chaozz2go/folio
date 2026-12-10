import { useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { FolderInput } from "lucide-react";
import { importNotes } from "../api/shelf";
import type { ImportReport } from "../api/types";
import { useApp } from "../state/AppState";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** Settings card: a folder of Markdown notes (Obsidian, Joplin, …) becomes a book. */
export function ImportNotesCard({ onImported }: { onImported?(): void }) {
  const { openBook, requestLeave } = useApp();
  const [state, setState] = useState<ImportReport | "busy" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pick = async () => {
    setError(null);
    try {
      const folder = await openDialog({ directory: true, title: "Ordner mit den Notizen wählen (Obsidian-Vault, Joplin-Export …)" });
      if (typeof folder !== "string") return;
      setState("busy");
      setState(await importNotes(folder));
      onImported?.();
    } catch (e) {
      setState(null);
      setError(`Nicht übernommen: ${errText(e)}`);
    }
  };
  const report = state && state !== "busy" ? state : null;
  return (
    <section className="lib-card">
      <h2>Notizen übernehmen</h2>
      <p>
        Holt einen Ordner mit Markdown-Notizen als neues Buch ins Regal: einen Obsidian-Vault, einen Joplin-Export („Markdown + Front
        Matter“) oder jeden anderen Ordner mit <code>.md</code>-Dateien. Unterordner werden Kapitel, Verweise zwischen Notizen bleiben
        erhalten, Bilder und Anhänge kommen mit, Tags werden Schlagwörter. Der Ordner selbst bleibt unverändert.
      </p>
      <button type="button" disabled={state === "busy"} onClick={() => void pick()}>
        <FolderInput size={16} />
        {state === "busy" ? "Übernehme…" : "Ordner wählen…"}
      </button>
      {error && (
        <p role="alert" className="import-error">
          {error}
        </p>
      )}
      {report && (
        <div role="status" className="import-result">
          <p>
            {report.source === "Markdown" ? "Übernommen" : `Aus ${report.source} übernommen`}: {count(report.pages, "Seite", "Seiten")} in{" "}
            {count(report.chapters, "Kapitel", "Kapiteln")}
            {report.files > 0 && `, ${count(report.files, "Bild oder Anhang", "Bilder und Anhänge")}`}.{" "}
            <button type="button" onClick={() => requestLeave(() => openBook(report.bookId))}>
              Buch öffnen
            </button>
          </p>
          {report.missing.length > 0 && (
            <p className="import-missing">
              Nicht im Ordner gefunden (der Text bleibt stehen, nur ohne Verweis): {report.missing.join(", ")}
              {report.missing.length >= 20 && " …"}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
