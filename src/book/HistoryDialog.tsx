import { useEffect, useState } from "react";
import { listVersions, readVersion } from "../api/shelf";
import type { Version } from "../api/types";
import "../ui/dialog.css";

interface Props {
  pageId: string;
  /** Puts the version back; the dialog closes when it resolves. */
  onRestore(versionId: string): Promise<void>;
  onClose(): void;
  /** The version to show first (default: the newest). */
  initial?: string | null;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const when = (ms: number) =>
  new Date(ms).toLocaleString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Earlier versions of a page: pick one, read it, put it back. */
export function HistoryDialog({ pageId, onRestore, onClose, initial = null }: Props) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listVersions(pageId).then(
      (list) => {
        setVersions(list);
        setChosen(list.find((v) => v.id === initial)?.id ?? list[0]?.id ?? null);
      },
      (e) => setError(errText(e)),
    );
  }, [pageId]);

  useEffect(() => {
    if (!chosen) return;
    let cancelled = false;
    setText(null);
    readVersion(pageId, chosen).then(
      (t) => !cancelled && setText(t),
      (e) => !cancelled && setError(errText(e)),
    );
    return () => {
      cancelled = true;
    };
  }, [pageId, chosen]);

  async function restore() {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      await onRestore(chosen);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog history-dialog"
        role="dialog"
        aria-label="Verlauf"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <h2>Frühere Fassungen</h2>
        {error && (
          <p className="dialog-detail history-error" role="alert">
            {error}
          </p>
        )}
        {versions && versions.length === 0 && (
          <p>
            Noch keine früheren Fassungen. Folio merkt sich die vorige Fassung, sobald du die Seite
            änderst (höchstens alle 10 Minuten) und behält sie 30 Tage.
          </p>
        )}
        {versions && versions.length > 0 && (
          <div className="history-body">
            <ul className="history-list" role="listbox" aria-label="Fassungen">
              {versions.map((v) => (
                <li
                  key={v.id}
                  role="option"
                  aria-selected={v.id === chosen}
                  className={v.id === chosen ? "on" : undefined}
                  onClick={() => setChosen(v.id)}
                >
                  {when(v.time)}
                </li>
              ))}
            </ul>
            <pre className="history-text">{text ?? "Lädt…"}</pre>
          </div>
        )}
        <div className="dialog-actions">
          <button type="button" autoFocus onClick={onClose}>
            Schließen
          </button>
          {versions && versions.length > 0 && (
            <button
              type="button"
              aria-label="Diese Fassung wiederherstellen"
              disabled={busy || !chosen}
              onClick={() => void restore()}
            >
              Wiederherstellen
            </button>
          )}
        </div>
        {versions && versions.length > 0 && (
          <p className="history-hint">Die jetzige Fassung wird vorher selbst gesichert.</p>
        )}
      </div>
    </div>
  );
}
