import { useEffect, useMemo, useState } from "react";
import { listVersions, readPage, readVersion } from "../api/shelf";
import { diffLines } from "./diff";
import type { Version } from "../api/types";
import "../ui/dialog.css";
import { useDialogOverlay } from "../ui/useDialogOverlay";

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

/** Earlier versions of a page: pick one, read it or what changed since, put it back. */
export function HistoryDialog({ pageId, onRestore, onClose, initial = null }: Props) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [compare, setCompare] = useState(false);
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    if (!compare || current !== null) return;
    readPage(pageId).then(setCurrent, (e) => setError(errText(e)));
  }, [compare, current, pageId]);

  const diff = useMemo(() => (compare && text !== null && current !== null ? diffLines(text, current) : null), [compare, text, current]);

  useEffect(() => {
    listVersions(pageId).then(
      (list) => {
        setVersions(list);
        setChosen(list.find((v) => v.id === initial)?.id ?? list[0]?.id ?? null);
      },
      (e) => setError(errText(e)),
    );
    // `initial` only picks the version shown first; choosing another must not be undone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const overlay = useDialogOverlay(onClose);
  return (
    <div {...overlay}>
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
            Noch keine früheren Fassungen. Folio merkt sich die vorige Fassung, sobald du die Seite änderst (höchstens alle 10 Minuten) und
            behält sie 30 Tage.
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
                  <span>{when(v.time)}</span>
                  {v.author && <span className="history-author">{v.author}</span>}
                </li>
              ))}
            </ul>
            <div className="history-view">
              <div className="history-mode" role="group" aria-label="Ansicht">
                <button type="button" className={compare ? undefined : "on"} aria-pressed={!compare} onClick={() => setCompare(false)}>
                  Diese Fassung
                </button>
                <button type="button" className={compare ? "on" : undefined} aria-pressed={compare} onClick={() => setCompare(true)}>
                  Was sich seitdem geändert hat
                </button>
              </div>
              {!compare && <pre className="history-text">{text ?? "Lädt…"}</pre>}
              {compare && (
                <div className="history-text history-diff" aria-label="Änderungen seit dieser Fassung">
                  {diff === null && "Lädt…"}
                  {diff?.every((p) => p.kind === "same") && <p className="history-same">Diese Fassung ist gleich wie die jetzige.</p>}
                  {diff?.map((p, i) =>
                    p.lines.map((l, j) => (
                      <div key={`${i}-${j}`} className={`diff-${p.kind}`}>
                        <span className="diff-sign" aria-hidden="true">
                          {p.kind === "added" ? "+" : p.kind === "removed" ? "−" : " "}
                        </span>
                        {l || " "}
                      </div>
                    )),
                  )}
                </div>
              )}
            </div>
          </div>
        )}
        {compare && diff && (
          <p className="history-legend">
            <span className="diff-removed">rot</span> stand in dieser Fassung und ist heute weg, <span className="diff-added">grün</span>{" "}
            ist seitdem dazugekommen.
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" autoFocus onClick={onClose}>
            Schließen
          </button>
          {versions && versions.length > 0 && (
            <button type="button" aria-label="Diese Fassung wiederherstellen" disabled={busy || !chosen} onClick={() => void restore()}>
              Wiederherstellen
            </button>
          )}
        </div>
        {versions && versions.length > 0 && <p className="history-hint">Die jetzige Fassung wird vorher selbst gesichert.</p>}
      </div>
    </div>
  );
}
