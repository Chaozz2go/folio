import { useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { fileUrl, printPdf, saveExport } from "../api/shelf";
import type { Filed } from "../api/types";
import { mergeDocuments, printKind, type PrintFile } from "./merge";
import { rasterizePdf } from "./rasterize";
import "../ui/dialog.css";
import { useDialogOverlay } from "../ui/useDialogOverlay";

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
  /** Built, but not every chosen document could be read: out only once the user says so. */
  const [held, setHeld] = useState<{
    how: "print" | "save";
    merged: { pdf: Uint8Array; skipped: string[] };
    ready: number;
    wanted: number;
  } | null>(null);

  const toggle = (id: string) => {
    setHeld(null);
    setChosen((c) => {
      const next = new Set(c);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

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

  /** Out to the PDF program, or into a file the user picks. */
  const output = async (how: "print" | "save", pdf: Uint8Array) => {
    const name = `${title} ${stamp()}.pdf`;
    if (how === "print") {
      await printPdf(name, pdf);
      return true;
    }
    const path = await save({ defaultPath: name, filters: [{ name: "PDF", extensions: ["pdf"] }] });
    if (!path) return false;
    await saveExport(path, pdf);
    return true;
  };

  const run = async (how: "print" | "save") => {
    setBusy(true);
    setHeld(null);
    try {
      const wanted = printable.filter((d) => chosen.has(d.pageId)).length;
      const merged = await build();
      // An Akte with a document missing does not go out without the user knowing it.
      if (merged.skipped.length > 0) {
        setHeld({ how, merged, ready: wanted - merged.skipped.length, wanted });
        return;
      }
      if (await output(how, merged.pdf)) onClose();
    } catch (e) {
      if (!(e instanceof NothingToPrint)) onError(`Drucken ging nicht: ${errText(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const goOn = async () => {
    if (!held) return;
    setBusy(true);
    try {
      if (await output(held.how, held.merged.pdf)) onClose();
    } catch (e) {
      onError(`Drucken ging nicht: ${errText(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const overlay = useDialogOverlay(onClose);
  return (
    <div {...overlay}>
      <div
        className="dialog akte-print"
        role="dialog"
        aria-label="Akte drucken"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <h2>Akte drucken</h2>
        <p className="dialog-hint">
          Folio fügt die gewählten Dokumente in dieser Reihenfolge zu einer PDF zusammen und öffnet sie in deinem PDF-Programm zum Drucken.
        </p>
        <div className="akte-print-choose">
          <span>
            {chosen.size} von {printable.length} ausgewählt
          </span>
          <button
            type="button"
            className="link-btn"
            disabled={busy}
            onClick={() => {
              setHeld(null);
              setChosen(new Set(printable.map((d) => d.pageId)));
            }}
          >
            Alle
          </button>
          <button
            type="button"
            className="link-btn"
            disabled={busy}
            onClick={() => {
              setHeld(null);
              setChosen(new Set());
            }}
          >
            Keine
          </button>
        </div>
        <ul className="akte-print-list">
          {printable.map((d) => (
            <li key={d.pageId}>
              <label>
                <input type="checkbox" checked={chosen.has(d.pageId)} disabled={busy} onChange={() => toggle(d.pageId)} />
                <span>{d.name.replace(/\.[^.]+$/, "")}</span>
              </label>
            </li>
          ))}
        </ul>
        {docs.length > printable.length && (
          <p className="dialog-hint">Dateien, die keine PDF oder kein Bild sind, werden nicht gedruckt.</p>
        )}
        {held ? (
          <div className="dialog-detail akte-print-held" role="alert">
            <p>
              {held.ready} von {held.wanted} Dokumenten bereit. Es fehlt: {held.merged.skipped.join(", ")}
            </p>
            <p className="dialog-hint">Verschoben, umbenannt oder nicht lesbar. Ist es wieder da, versuch es noch einmal.</p>
            <button type="button" disabled={busy} onClick={() => void run(held.how)}>
              Erneut versuchen
            </button>
          </div>
        ) : (
          skipped.length > 0 && (
            <p className="dialog-detail" role="alert">
              Nicht lesbar: {skipped.join(", ")}
            </p>
          )
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Abbrechen
          </button>
          {held ? (
            <button type="button" className="primary" disabled={busy} onClick={() => void goOn()}>
              Mit {held.ready === 1 ? "1 Dokument" : `${held.ready} Dokumenten`} fortfahren
            </button>
          ) : (
            <>
              <button type="button" disabled={busy || chosen.size === 0} onClick={() => void run("save")}>
                Speichern unter…
              </button>
              <button type="button" disabled={busy || chosen.size === 0} onClick={() => void run("print")}>
                {busy ? "Füge zusammen…" : "Drucken"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
