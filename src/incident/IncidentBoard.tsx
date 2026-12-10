import { useCallback, useEffect, useMemo, useState } from "react";
import { Columns3, List, Plus, Search, Siren } from "lucide-react";
import { createIncident, listIncidents } from "../api/shelf";
import type { Incident } from "../api/types";
import { useShelfChanged } from "../state/AppState";
import { readFlag, writeFlag } from "../ui/prefs";
import { PHASES, PRIORITIES, PRIORITY_HINT, duration, isOpen, parseStamp, phaseOf, showStamp, type Phase } from "./incident";
import "./incident.css";
import { useDialogOverlay } from "../ui/useDialogOverlay";

type Filter = "open" | "review" | "done" | "all";

interface Props {
  bookId: string;
  title: string;
  onOpen(pageId: string): void;
  /** A new incident was created (open it for writing). */
  onCreated(pageId: string): void;
  onError(message: string): void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const LIST_KEY = "folio.incidents.list";

/** Which list filter an incident falls under. */
function group(status: string): Exclude<Filter, "all"> {
  const p = phaseOf(status);
  return p === "untersuchen" ? "open" : p === "abgeschlossen" ? "done" : "review";
}

const COLUMNS: { title: string; phases: Phase[] }[] = [
  { title: "Untersuchen", phases: ["untersuchen"] },
  { title: "Beobachten", phases: ["beobachten"] },
  { title: "Nachbereitung", phases: ["nachbereitung"] },
  { title: "Abgeschlossen", phases: ["abgeschlossen"] },
];
/** Closed incidents shown in the board before "… weitere". */
const DONE_SHOWN = 8;

/** "15.12.2026" → Date. */
function parseDue(s: string): Date | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s.trim());
  return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
}

/** Figures for the current month. */
export function monthFigures(incidents: Incident[], now = new Date()) {
  const inMonth = incidents.filter((i) => {
    const d = parseStamp(i.start);
    return d && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  });
  const fixes = inMonth
    .map((i) => {
      const a = parseStamp(i.start);
      const b = parseStamp(i.resolved);
      return a && b ? b.getTime() - a.getTime() : null;
    })
    .filter((v): v is number => v !== null);
  const counts = new Map<string, number>();
  for (const i of inMonth)
    for (const s of i.systems
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean))
      counts.set(s, (counts.get(s) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return {
    count: inMonth.length,
    p1: inMonth.filter((i) => i.priority === "P1").length,
    avgFix: fixes.length ? fixes.reduce((a, b) => a + b, 0) / fixes.length : null,
    topSystem: top ? `${top[0]} (${top[1]})` : null,
  };
}

/** The overview of an incident book: what runs, what is left to do, how the month went. */
export function IncidentBoard({ bookId, title, onOpen, onCreated, onError }: Props) {
  const [incidents, setIncidents] = useState<Incident[] | null>(null);
  const [asList, setAsList] = useState(() => readFlag(LIST_KEY));
  const [filter, setFilter] = useState<Filter>("open");
  const [prio, setPrio] = useState<string>("");
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [allDone, setAllDone] = useState(false);

  const load = useCallback(() => {
    listIncidents(bookId).then(setIncidents, (e) => onError(errText(e)));
  }, [bookId, onError]);
  useEffect(load, [load]);
  useShelfChanged((ids) => {
    if (ids.some((id) => id === bookId || id.startsWith(`${bookId}/`))) load();
  });

  const matching = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (incidents ?? []).filter(
      (i) =>
        (!prio || i.priority === prio) &&
        (!q || [i.number, i.title, i.systems, i.lead, i.tech, i.comms].some((v) => v.toLowerCase().includes(q))),
    );
  }, [incidents, prio, query]);
  const shown = matching.filter((i) => filter === "all" || group(i.status) === filter);
  const count = (f: Filter) => matching.filter((i) => f === "all" || group(i.status) === f).length;

  const followUps = useMemo(
    () =>
      (incidents ?? [])
        .flatMap((i) => i.followUps.map((t) => ({ ...t, incident: i })))
        .sort((a, b) => (parseDue(a.due)?.getTime() ?? Infinity) - (parseDue(b.due)?.getTime() ?? Infinity)),
    [incidents],
  );
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const figures = monthFigures(incidents ?? []);
  const running = (incidents ?? []).filter((i) => isOpen(i.status));

  const switchView = (list: boolean) => {
    writeFlag(LIST_KEY, list);
    setAsList(list);
  };

  const card = (i: Incident) => {
    const start = parseStamp(i.start);
    const end = parseStamp(i.resolved);
    const time = start
      ? end
        ? `behoben nach ${duration(end.getTime() - start.getTime())}`
        : `läuft seit ${duration(Date.now() - start.getTime())}`
      : "";
    return (
      <button key={i.pageId} type="button" className={`incident-card prio-edge-${i.priority || "P3"}`} onClick={() => onOpen(i.pageId)}>
        <span className="incident-card-top">
          <span className="mono">{i.number}</span>
          <span className={`incident-pill prio-${i.priority || "P3"}`}>{i.priority || "P3"}</span>
        </span>
        <span className="incident-card-title">{i.title}</span>
        {i.systems && <span className="incident-card-meta">{i.systems}</span>}
        <span className="incident-card-meta">
          {i.lead ? `Leitung: ${i.lead}` : "Keine Leitung"}
          {time && ` · ${time}`}
        </span>
        {i.followUps.length > 0 && <span className="incident-card-meta">{i.followUps.length} offene Folgeaufgaben</span>}
      </button>
    );
  };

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
              : running.length === 0
                ? "Gerade läuft keine Störung."
                : `${running.length} ${running.length === 1 ? "Störung läuft" : "Störungen laufen"}, ${running.filter((i) => i.priority === "P1").length} davon P1.`}
          </p>
        </div>
        <button type="button" className="incident-new" onClick={() => setCreating(true)}>
          <Plus size={16} />
          Neuer Incident
        </button>
      </header>

      {incidents !== null && incidents.length > 0 && (
        <section className="incident-figures" aria-label="Dieser Monat">
          <div>
            <b>{figures.count}</b>
            <span>Incidents diesen Monat</span>
          </div>
          <div>
            <b>{figures.p1}</b>
            <span>davon P1</span>
          </div>
          <div>
            <b>{figures.avgFix === null ? "–" : duration(figures.avgFix)}</b>
            <span>bis zur Behebung (Ø)</span>
          </div>
          <div>
            <b>{figures.topSystem ?? "–"}</b>
            <span>am häufigsten betroffen</span>
          </div>
        </section>
      )}

      <div className="incident-filters">
        <div className="segmented" role="radiogroup" aria-label="Ansicht">
          <button type="button" role="radio" aria-checked={!asList} onClick={() => switchView(false)} title="Tafel nach Phasen">
            <Columns3 size={15} /> Tafel
          </button>
          <button type="button" role="radio" aria-checked={asList} onClick={() => switchView(true)} title="Tabelle">
            <List size={15} /> Liste
          </button>
        </div>
        {asList && (
          <div className="segmented" role="radiogroup" aria-label="Phasen-Filter">
            {(
              [
                ["open", "Laufend"],
                ["review", "Behoben & Nachbereitung"],
                ["done", "Abgeschlossen"],
                ["all", "Alle"],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" role="radio" aria-checked={filter === id} onClick={() => setFilter(id)}>
                {label} <small>{count(id)}</small>
              </button>
            ))}
          </div>
        )}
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

      {incidents !== null && incidents.length === 0 && (
        <p className="incident-empty">Noch keine Incidents. „Neuer Incident“ legt den ersten an.</p>
      )}

      {incidents !== null && incidents.length > 0 && !asList && (
        <div className="incident-columns">
          {COLUMNS.map((col) => {
            const items = matching.filter((i) => col.phases.includes(phaseOf(i.status)));
            const done = col.phases.includes("abgeschlossen");
            const visible = done && !allDone ? items.slice(0, DONE_SHOWN) : items;
            return (
              <section key={col.title} className="incident-column" aria-label={col.title}>
                <h2>
                  {col.title} <small>{items.length}</small>
                </h2>
                {visible.map(card)}
                {done && !allDone && items.length > DONE_SHOWN && (
                  <button type="button" className="incident-more" onClick={() => setAllDone(true)}>
                    {items.length - DONE_SHOWN} weitere
                  </button>
                )}
              </section>
            );
          })}
        </div>
      )}

      {asList && incidents !== null && incidents.length > 0 && shown.length === 0 && <p className="incident-empty">Nichts gefunden.</p>}
      {asList && shown.length > 0 && (
        <table className="incident-table">
          <thead>
            <tr>
              <th>Nummer</th>
              <th>Titel</th>
              <th>Phase</th>
              <th>Prio</th>
              <th>Systeme</th>
              <th>Beginn</th>
              <th>Leitung</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((i) => (
              <tr key={i.pageId} onClick={() => onOpen(i.pageId)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen(i.pageId)}>
                <td className="mono">{i.number}</td>
                <td className="incident-title">{i.title}</td>
                <td>
                  <span className={`incident-pill phase-pill-${phaseOf(i.status)}`}>
                    {PHASES.find((p) => p.id === phaseOf(i.status))!.label}
                  </span>
                </td>
                <td>
                  <span className={`incident-pill prio-${i.priority || "P3"}`}>{i.priority || "P3"}</span>
                </td>
                <td>{i.systems}</td>
                <td className="nowrap">
                  {showStamp(i.start)}
                  {i.resolved && <small> behoben {showStamp(i.resolved)}</small>}
                </td>
                <td>{i.lead}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {followUps.length > 0 && (
        <section className="incident-followups" aria-label="Offene Folgeaufgaben">
          <h2>
            Offene Folgeaufgaben <small>{followUps.length}</small>
          </h2>
          <ul>
            {followUps.map((t, n) => {
              const due = parseDue(t.due);
              const late = !!due && due < today;
              return (
                <li key={`${t.incident.pageId}-${n}`}>
                  <button type="button" onClick={() => onOpen(t.incident.pageId)}>
                    <span className="incident-followup-text">{t.text}</span>
                    <span className="incident-card-meta">
                      {t.incident.number}
                      {t.owner && ` · ${t.owner}`}
                    </span>
                    {t.due && (
                      <span className={`incident-due${late ? " late" : ""}`}>{late ? `überfällig seit ${t.due}` : `bis ${t.due}`}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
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

export function NewIncidentDialog({
  onCancel,
  onCreate,
  books,
}: {
  onCancel(): void;
  onCreate(title: string, priority: string, systems: string, bookId?: string): void;
  /** Several incident books: which one gets it. */
  books?: { id: string; title: string }[];
}) {
  const [bookId, setBookId] = useState(books?.[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState("P3");
  const [systems, setSystems] = useState("");
  const submit = () => title.trim() && onCreate(title.trim(), priority, systems.trim(), bookId || undefined);
  const overlay = useDialogOverlay(onCancel);
  return (
    <div {...overlay}>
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
        {books && books.length > 1 && (
          <label className="field">
            <span>Incident-Buch</span>
            <select aria-label="Incident-Buch" value={bookId} onChange={(e) => setBookId(e.target.value)}>
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span>Was ist gestört?</span>
          <input
            autoFocus
            aria-label="Titel"
            placeholder="z. B. Mailserver nicht erreichbar"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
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
          <small className="dialog-hint">{PRIORITY_HINT[priority]}. Die passende Checkliste kommt mit.</small>
        </div>
        <label className="field">
          <span>Betroffene Systeme</span>
          <input
            aria-label="Betroffene Systeme"
            placeholder="z. B. Exchange, VPN"
            value={systems}
            onChange={(e) => setSystems(e.target.value)}
          />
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
