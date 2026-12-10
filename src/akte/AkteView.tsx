import { AKTE_CHANGED } from "./events";
import { useCallback, useEffect, useState } from "react";
import { CornerUpLeft, FileText, FolderOpen, Printer } from "lucide-react";
import { akteAssign, akteImport, akteUnassign, akteView, createExampleList, listDocLists, setAkteList } from "../api/shelf";
import type { AkteView as View, DocList } from "../api/types";
import { useShelfChanged } from "../state/AppState";
import { FilePreview } from "./FilePreview";
import { PrintDialog } from "./PrintDialog";
import "./akte.css";

interface Props {
  /** A file just dropped in: shown first (to be filed). */
  /** Scans just dropped on the Akte, in their order: the first is shown, then the next. */
  stack?: string[] | null;
  bookId: string;
  title: string;
  onOpenPage(pageId: string): void;
  onError(message: string): void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const withoutExt = (name: string) => name.replace(/\.[^.]+$/, "");

/** An Akte: files still to file (preview, kind, "Zuordnen"), the sorted documents and "Akte drucken". */
export function AkteView({ bookId, title, stack: dropped = null, onOpenPage, onError }: Props) {
  const [view, setView] = useState<View | null>(null);
  /** The scans dropped together, in their order: worked through one after the other. */
  const [stack, setStack] = useState<string[]>(dropped ?? []);
  const [selected, setSelected] = useState<string | null>(dropped?.[0] ?? null);
  const [kind, setKind] = useState("");
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [dropping, setDropping] = useState(false);

  /** Files dragged onto the Akte wait under "Noch zuzuordnen". */
  const drop = async (files: FileList) => {
    setDropping(false);
    const names: string[] = [];
    for (const f of Array.from(files)) {
      try {
        names.push(await akteImport(bookId, f.name, new Uint8Array(await f.arrayBuffer())));
      } catch (e) {
        onError(`„${f.name}“ nicht übernommen: ${errText(e)}`);
      }
    }
    if (names.length) {
      setStack(names);
      setSelected(names[0]);
    }
    load();
  };

  const load = useCallback(() => {
    akteView(bookId).then(
      (v) => {
        setView(v);
        // The count beside the overview in the chapter tree follows.
        window.dispatchEvent(new CustomEvent(AKTE_CHANGED, { detail: bookId }));
      },
      (e) => onError(errText(e)),
    );
  }, [bookId, onError]);
  useEffect(load, [load]);
  /** All document lists, to choose the Akte's one. */
  const [lists, setLists] = useState<DocList[]>([]);
  const loadLists = useCallback(() => {
    Promise.resolve()
      .then(() => listDocLists())
      .then(
        (l) => setLists(Array.isArray(l) ? l : []),
        () => {},
      );
  }, []);
  useEffect(loadLists, [loadLists]);
  const chooseList = (pageId: string) =>
    void setAkteList(bookId, pageId || null).then(
      () => load(),
      (e) => onError(errText(e)),
    );
  useShelfChanged((ids) => {
    if (ids.length) {
      load();
      loadLists();
    }
  });
  // Files still being copied: look again in a moment.
  const settling = view?.loose.some((l) => l.settling) ?? false;
  useEffect(() => {
    if (!settling) return;
    const t = setTimeout(load, 3000);
    return () => clearTimeout(t);
  }, [settling, load, view]);

  const current = view?.loose.find((l) => l.name === selected) ?? null;
  useEffect(() => {
    if (current) setKind(current.suggested ?? "");
  }, [current?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!view) return null;

  // "2 von 10": where in the stack of dropped scans the one shown is.
  const stackPos =
    current && stack.length > 1 && stack.includes(current.name) ? `${stack.indexOf(current.name) + 1} von ${stack.length}` : null;

  const assign = async () => {
    if (!current || !kind) return;
    setBusy(true);
    try {
      await akteAssign(bookId, current.name, kind);
      // The next scan of the stack, else the first one still to file.
      const ready = (name: string) => view.loose.some((l) => l.name === name && !l.settling);
      const next =
        stack.find((n) => n !== current.name && ready(n)) ?? view.loose.find((l) => l.name !== current.name && !l.settling)?.name;
      setSelected(next ?? null);
      load();
    } catch (e) {
      onError(errText(e));
      load();
    } finally {
      setBusy(false);
    }
  };

  const unassign = async (pageId: string) => {
    try {
      await akteUnassign(pageId);
      load();
    } catch (e) {
      onError(errText(e));
    }
  };

  return (
    <div
      className={`akte${dropping ? " dropping" : ""}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDropping(true);
        }
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDropping(false)}
      onDrop={(e) => {
        if (e.dataTransfer.files.length === 0) return;
        e.preventDefault();
        void drop(e.dataTransfer.files);
      }}
    >
      <header className="akte-head">
        <FolderOpen size={26} strokeWidth={1.5} />
        <div>
          <h1>{title}</h1>
          <p>
            {view.filed.length} {view.filed.length === 1 ? "Dokument" : "Dokumente"}
            {view.list && lists.length <= 1 ? ` · sortiert nach „${view.list.title}“` : ""}
            {lists.length > 1 && (
              <>
                {" · sortiert nach "}
                <select aria-label="Dokumentliste der Akte" value={view.list?.pageId ?? ""} onChange={(e) => chooseList(e.target.value)}>
                  <option value="">– Liste wählen –</option>
                  {lists.map((l) => (
                    <option key={l.pageId} value={l.pageId}>
                      {l.title}
                    </option>
                  ))}
                </select>
              </>
            )}
          </p>
        </div>
        {/* The main action while nothing waits to be filed; else "Zuordnen" below is. */}
        <button
          type="button"
          className={view.loose.length === 0 ? "primary" : "akte-print-btn"}
          disabled={view.filed.length === 0}
          onClick={() => setPrinting(true)}
        >
          <Printer size={16} /> Akte drucken
        </button>
      </header>

      {view.note && (
        <div className="akte-nolist" role="status">
          <span>{view.note}</span>
        </div>
      )}
      {!view.list && lists.length > 1 && (
        <div className="akte-nolist" role="status">
          <span>Wähle oben, nach welcher Dokumentliste diese Akte geordnet wird.</span>
        </div>
      )}
      {!view.list && lists.length <= 1 && (
        <div className="akte-nolist" role="status">
          <span>
            Noch keine Dokumentliste. Sie legt fest, welche Dokumentarten es gibt und in welcher Reihenfolge sie in der Akte stehen.
          </span>
          <button
            type="button"
            onClick={() =>
              void createExampleList().then(
                () => {
                  loadLists();
                  load();
                },
                (e) => onError(errText(e)),
              )
            }
          >
            Beispiel-Liste anlegen
          </button>
        </div>
      )}

      {view.loose.length > 0 && (
        <section className="akte-loose" aria-label="Noch zuzuordnen">
          <h2>Noch zuzuordnen ({view.loose.length})</h2>
          <div className="akte-loose-body">
            <ul className="akte-loose-list">
              {view.loose.map((l) => (
                <li key={l.name}>
                  <button type="button" className={l.name === selected ? "on" : undefined} onClick={() => setSelected(l.name)}>
                    <FileText size={15} />
                    <span title={l.name}>{l.name}</span>
                    {l.settling && <small>wird noch kopiert …</small>}
                  </button>
                </li>
              ))}
            </ul>
            <div className="akte-loose-detail">
              {current ? (
                <>
                  <div className="akte-assign">
                    <label>
                      <span>Dokument</span>
                      <select aria-label="Dokumentart" value={kind} onChange={(e) => setKind(e.target.value)}>
                        <option value="">– bitte wählen –</option>
                        {view.list?.types.map((t) => (
                          <option key={t.name} value={t.name}>
                            {t.nr ? `${t.nr} · ` : ""}
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button type="button" className="primary" disabled={busy || !kind || current.settling} onClick={() => void assign()}>
                      Zuordnen
                    </button>
                    {stackPos && <span className="akte-stack-pos">{stackPos}</span>}
                    {current.settling && <span className="akte-settling">Die Datei wird noch kopiert …</span>}
                  </div>
                  <FilePreview path={current.path} name={current.name} />
                </>
              ) : (
                <p className="akte-hint">Eine Datei links anklicken, ansehen und ihre Dokumentart wählen.</p>
              )}
            </div>
          </div>
        </section>
      )}

      <section className="akte-docs" aria-label="Akte">
        <h2>Akte</h2>
        {view.filed.length === 0 ? (
          <p className="akte-hint">Noch keine Dokumente. Dateien in den Ordner der Akte kopieren oder hierher ziehen, dann zuordnen.</p>
        ) : (
          <ol>
            {view.filed.map((d) => (
              <li key={d.pageId} className={d.known ? undefined : "unknown"}>
                <button type="button" className="akte-doc" onClick={() => onOpenPage(d.pageId)}>
                  <FileText size={15} />
                  <span>{withoutExt(d.name)}</span>
                  {!d.known && <small>nicht in der Liste</small>}
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`${withoutExt(d.name)} zurück zu „Noch zuzuordnen“`}
                  title="Zurück zu „Noch zuzuordnen“ (zum neu Zuordnen)"
                  onClick={() => void unassign(d.pageId)}
                >
                  <CornerUpLeft size={15} />
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>

      {printing && <PrintDialog title={title} docs={view.filed} onClose={() => setPrinting(false)} onError={onError} />}
    </div>
  );
}
