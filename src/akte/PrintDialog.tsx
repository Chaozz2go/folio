import { useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { fileUrl, printPdf, saveExport } from "../api/shelf";
import type { Filed } from "../api/types";
import { mergeDocuments, printKind, type PrintFile } from "./merge";
import { rasterizePdf } from "./rasterize";
import "../ui/dialog.css";

interface Props {
  title: string;
  docs: Filed[];
  onClose(): void;
  onError(message: string): void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** None of the chosen documents could be read: there is nothing to print. */
class NothingToPrint extends Error {}

/** "2026-12-02 15-04" (local time) for file names. */
function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}`;
}

/** Picks the documents to print (all to start with) and puts them into one PDF. */
export function PrintDialog({ title, docs, onClose, onError }: Props) {
  const printable = docs.filter((d) => d.printable);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(printable.map((d) => d.pageId)));
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState<string[]>([]);

  const toggle = (id: string) =>
    setChosen((c) => {
      const next = new Set(c);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** The chosen documents as one PDF, in the order of the Akte. */
  const build = async () => {
    const files: PrintFile[] = [];
    const missing: string[] = [];
    const wanted = printable.filter((d) => chosen.has(d.pageId));
    for (const d of wanted) {
      try {
        const res = await fetch(fileUrl(d.path));
        if (!res.ok) throw new Error(String(res.status));
        files.push({ name: d.name, bytes: new Uint8Array(await res.arrayBuffer()), kind: printKind(d.name) ?? "pdf" });
      } catch {
        // gone or renamed meanwhile (someone else sorted the Akte)
        missing.push(d.name);
      }
    }
    const merged = await mergeDocuments(files, { rasterize: rasterizePdf });
    const skipped = [...missing, ...merged.skipped];
    setSkipped(skipped);
    if (skipped.length >= wanted.length) throw new NothingToPrint();
    return { ...merged, skipped };
  };

  const run = async (how: "print" | "save") => {
    setBusy(true);
    try {
      const name = `${title} ${stamp()}.pdf`;
      let merged;
      if (how === "print") {
        merged = await build();
        await printPdf(name, merged.pdf);
      } else {
        const path = await save({ defaultPath: name, filters: [{ name: "PDF", extensions: ["pdf"] }] });
        if (!path) return;
        merged = await build();
        await saveExport(path, merged.pdf);
      }
      // Something could not be read: stay open, so it is seen.
      if (merged.skipped.length === 0) onClose();
    } catch (e) {
      if (!(e instanceof NothingToPrint)) onError(`Drucken ging nicht: ${errText(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div className="dialog akte-print" role="dialog" aria-label="Akte drucken" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <h2>Akte drucken</h2>
        <p className="dialog-hint">Folio fügt die gewählten Dokumente in dieser Reihenfolge zu einer PDF zusammen und öffnet sie in deinem PDF-Programm zum Drucken.</p>
        <ul className="akte-print-list">
          {printable.map((d) => (
            <li key={d.pageId}>
              <label>
                <input type="checkbox" checked={chosen.has(d.pageId)} onChange={() => toggle(d.pageId)} />
                <span>{d.name.replace(/\.[^.]+$/, "")}</span>
              </label>
            </li>
          ))}
        </ul>
        {docs.length > printable.length && <p className="dialog-hint">Dateien, die keine PDF oder kein Bild sind, werden nicht gedruckt.</p>}
        {skipped.length > 0 && (
          <p className="dialog-detail" role="alert">
            Nicht lesbar und übersprungen: {skipped.join(", ")}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Abbrechen
          </button>
          <button type="button" disabled={busy || chosen.size === 0} onClick={() => void run("save")}>
            Speichern unter…
          </button>
          <button type="button" disabled={busy || chosen.size === 0} onClick={() => void run("print")}>
            {busy ? "Füge zusammen…" : "Drucken"}
          </button>
        </div>
      </div>
    </div>
  );
}
