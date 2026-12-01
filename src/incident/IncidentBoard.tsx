import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Search, Siren } from "lucide-react";
import { createIncident, listIncidents } from "../api/shelf";
import type { Incident } from "../api/types";
import { useShelfChanged } from "../state/AppState";
import { PRIORITIES, PRIORITY_HINT, isOpen, showStamp } from "./incident";
import "./incident.css";

type Filter = "open" | "done" | "all";

interface Props {
  bookId: string;
  title: string;
  onOpen(pageId: string): void;
  /** A new incident was created (open it for writing). */
  onCreated(pageId: string): void;
  onError(message: string): void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The overview of an incident book: what is open, how urgent, who is on it. */
export function IncidentBoard({ bookId, title, onOpen, onCreated, onError }: Props) {
  const [incidents, setIncidents] = useState<Incident[] | null>(null);
  const [filter, setFilter] = useState<Filter>("open");
  const [prio, setPrio] = useState<string>("");
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => {
    listIncidents(bookId).then(setIncidents, (e) => onError(errText(e)));
  }, [bookId, onError]);
  useEffect(load, [load]);
  useShelfChanged((ids) => {
    if (ids.some((id) => id === bookId || id.startsWith(`${bookId}/`))) load();
  });

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (incidents ?? []).filter(
      (i) =>
        (filter === "all" || (filter === "open") === isOpen(i.status)) &&
        (!prio || i.priority === prio) &&
        (!q || [i.number, i.title, i.systems, i.owner].some((v) => v.toLowerCase().includes(q))),
    );
  }, [incidents, filter, prio, query]);

  const count = (f: Filter) => (incidents ?? []).filter((i) => f === "all" || (f === "open") === isOpen(i.status)).length;

  return (
    <div className="incident-board">
      <header className="incident-board-head">
        <span className="incident-board-icon">
          <Siren size={26} strokeWidth={1.5} />
        </span>
        <div>
          <h1>{title}</h1>
          <p>
            {incidents === null
              ? " "
              : count("open") === 0
                ? "Keine offenen Incidents."
                : `${count("open")} offen, ${incidents.filter((i) => isOpen(i.status) && i.priority === "P1").length} davon P1.`}
          </p>
        </div>
        <button type="button" className="incident-new" onClick={() => setCreating(true)}>
          <Plus size={16} />
          Neuer Incident
        </button>
      </header>

      <div className="incident-filters">
        <div className="segmented" role="radiogroup" aria-label="Status-Filter">
          {(
            [
              ["open", "Offen"],
              ["done", "Gelöst"],
              ["all", "Alle"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={filter === id} onClick={() => setFilter(id)}>
              {label} <small>{count(id)}</small>
            </button>
          ))}
        </div>
        <select aria-label="Priorität" value={prio} onChange={(e) => setPrio(e.target.value)}>
          <option value="">Alle Prioritäten</option>
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {p} – {PRIORITY_HINT[p].split(" – ")[0]}
            </option>
          ))}
        </select>
        <label className="incident-search">
          <Search size={15} />
          <input
            aria-label="Incidents durchsuchen"
            placeholder="Nummer, Titel, System, Person …"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>

      {incidents !== null && shown.length === 0 && (
        <p className="incident-empty">
          {incidents.length === 0 ? "Noch keine Incidents. „Neuer Incident“ legt den ersten an." : "Nichts gefunden."}
        </p>
      )}
      {shown.length > 0 && (
        <table className="incident-table">
          <thead>
            <tr>
              <th>Nummer</th>
              <th>Titel</th>
              <th>Status</th>
              <th>Prio</th>
              <th>Systeme</th>
              <th>Beginn</th>
              <th>Verantwortlich</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((i) => (
              <tr key={i.pageId} onClick={() => onOpen(i.pageId)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen(i.pageId)}>
                <td className="mono">{i.number}</td>
                <td className="incident-title">{i.title}</td>
                <td>
                  <span className={`incident-pill status-${(i.status || "offen").replace(/\s+/g, "-")}`}>{i.status || "offen"}</span>
                </td>
                <td>
                  <span className={`incident-pill prio-${i.priority || "P3"}`}>{i.priority || "P3"}</span>
                </td>
                <td>{i.systems}</td>
                <td className="nowrap">
                  {showStamp(i.start)}
                  {i.end && <small> bis {showStamp(i.end)}</small>}
                </td>
                <td>{i.owner}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {creating && (
        <NewIncidentDialog
          onCancel={() => setCreating(false)}
          onCreate={(t, p, s) => {
            setCreating(false);
            createIncident(bookId, t, p, s).then(onCreated, (e) => onError(`Incident nicht angelegt: ${errText(e)}`));
          }}
        />
      )}
    </div>
  );
}

function NewIncidentDialog({
  onCancel,
  onCreate,
}: {
  onCancel(): void;
  onCreate(title: string, priority: string, systems: string): void;
}) {
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState("P3");
  const [systems, setSystems] = useState("");
  const submit = () => title.trim() && onCreate(title.trim(), priority, systems.trim());
  return (
    <div className="dialog-overlay" onClick={onCancel}>
      <div
        className="dialog incident-dialog"
        role="dialog"
        aria-label="Neuer Incident"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel();
          if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") submit();
        }}
      >
        <h2>Neuer Incident</h2>
        <label className="field">
          <span>Was ist gestört?</span>
          <input autoFocus aria-label="Titel" placeholder="z. B. Mailserver nicht erreichbar" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="field">
          <span>Priorität</span>
          <div className="incident-prio-pick" role="radiogroup" aria-label="Priorität">
            {PRIORITIES.map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={priority === p}
                className={`incident-pill prio-${p}${priority === p ? " chosen" : ""}`}
                title={PRIORITY_HINT[p]}
                onClick={() => setPriority(p)}
              >
                {p}
              </button>
            ))}
          </div>
          <small className="dialog-hint">{PRIORITY_HINT[priority]}</small>
        </div>
        <label className="field">
          <span>Betroffene Systeme</span>
          <input aria-label="Betroffene Systeme" placeholder="z. B. Exchange, VPN" value={systems} onChange={(e) => setSystems(e.target.value)} />
        </label>
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="button" disabled={!title.trim()} onClick={submit}>
            Anlegen
          </button>
        </div>
      </div>
    </div>
  );
}
