import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowRight, BookOpen, CircleAlert, CircleCheck, Clock, Eye, Plus, Search, Siren } from "lucide-react";
import { createIncident, listIncidents, listRunbooks, readPage } from "../api/shelf";
import type { BookSummary, Incident, Runbook } from "../api/types";
import { useApp, useShelfChanged } from "../state/AppState";
import { duration, KINDS, parseEntry, parseStamp, phaseLabel, phaseOf, PHASES, PRIORITIES, sectionText, showStamp, TIMELINE, type Entry } from "./incident";
import { NewIncidentDialog } from "./IncidentBoard";
import "./overview.css";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const DAY = 86_400_000;

interface Found {
  bookId: string;
  incident: Incident;
}

/** P1 … P4 first, then without (or an unknown) priority; within, the oldest first. */
const prioRank = (p: string) => {
  const i = (PRIORITIES as readonly string[]).indexOf(p.trim().toUpperCase());
  return i < 0 ? PRIORITIES.length : i;
};
const startOf = (i: Incident) => parseStamp(i.start)?.getTime() ?? null;

/** "Allgemein/Runbooks/01 Betrieb/02 X.md" → "Allgemein/Runbooks". */
const bookOfPage = (pageId: string) => pageId.split("/").slice(0, -2).join("/");

/** Markdown of a list item, as plain text. */
const plainLine = (md: string) =>
  md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "(Bild)")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\\([\\`*_{}[\]()#+\-.!>|])/g, "$1")
    .replace(/(\*\*|__|\*|_|`)/g, "")
    .trim();

/** The visible timeline entries of an incident page, oldest first. */
function timelineOf(md: string): Entry[] {
  const out: Entry[] = [];
  for (const line of sectionText(md, TIMELINE).split("\n")) {
    if (!line.startsWith("- ")) continue;
    const e = parseEntry(plainLine(line.slice(2)));
    if (e && !e.hidden) out.push(e);
  }
  return out;
}

function Kpi({ label, Icon, tone, value, note }: { label: string; Icon: typeof Clock; tone: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className={`ov-kpi ${tone}`} role="group" aria-label={label}>
      <span className="ov-kpi-icon">
        <Icon size={22} strokeWidth={1.6} />
      </span>
      <div>
        <span className="ov-kpi-label">{label}</span>
        <strong>{value}</strong>
        {note && <small>{note}</small>}
      </div>
    </div>
  );
}

const PHASE_COLOR: Record<string, string> = {
  untersuchen: "#c0392b",
  beobachten: "#d68910",
  nachbereitung: "#5d8f5f",
  abgeschlossen: "#b9b4a8",
};

/** A ring of the phases' shares. */
function StatusRing({ counts, total }: { counts: [string, number][]; total: number }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const label = `Status: ${counts.map(([id, n]) => `${n} ${phaseLabel(id)}`).join(", ")}`;
  return (
    <svg className="ov-ring" viewBox="0 0 120 120" role="img" aria-label={label}>
      <circle cx="60" cy="60" r={r} fill="none" stroke="var(--c-hover)" strokeWidth="16" />
      {total > 0 &&
        counts.map(([id, n]) => {
          const len = (n / total) * c;
          const seg = (
            <circle
              key={id}
              cx="60"
              cy="60"
              r={r}
              fill="none"
              stroke={PHASE_COLOR[id]}
              strokeWidth="16"
              strokeDasharray={`${len} ${c - len}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 60 60)"
            />
          );
          offset += len;
          return seg;
        })}
      <text x="60" y="60" textAnchor="middle" className="ov-ring-total">
        {total}
      </text>
      <text x="60" y="78" textAnchor="middle" className="ov-ring-caption">
        Gesamt
      </text>
    </svg>
  );
}

/** All incident books of the area at a glance: what runs, what was fixed, where to look. */
export function IncidentsOverview({ books }: { books: BookSummary[] }) {
  const { openBook, requestLeave } = useApp();
  const [found, setFound] = useState<Found[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const [runbooks, setRunbooks] = useState<Runbook[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [prio, setPrio] = useState("");
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<{ pageId: string; entries: Entry[] | null } | null>(null);
  const [creating, setCreating] = useState(false);
  const [reload, setReload] = useState(0);
  useShelfChanged(() => setReload((n) => n + 1));

  const ids = useMemo(() => books.map((b) => b.id).join("\n"), [books]);
  useEffect(() => {
    let live = true;
    const later = <T,>(f: () => Promise<T>) => Promise.resolve().then(f);
    const list = ids ? ids.split("\n") : [];
    Promise.all(
      list.map((bookId) =>
        later(() => listIncidents(bookId)).then(
          (l) => ({ bookId, list: (l ?? []).map((incident) => ({ bookId, incident })), ok: true }),
          () => ({ bookId, list: [] as Found[], ok: false }),
        ),
      ),
    ).then((all) => {
      if (!live) return;
      setFound(all.flatMap((a) => a.list));
      setFailed(all.filter((a) => !a.ok).map((a) => a.bookId));
    });
    later(listRunbooks).then((r) => live && setRunbooks(r ?? []), () => {});
    return () => {
      live = false;
    };
  }, [ids, reload]);

  const now = Date.now();
  const active = found.filter((f) => phaseOf(f.incident.status) === "untersuchen");
  const fresh = active.filter((f) => (startOf(f.incident) ?? 0) > now - DAY).length;
  const watching = found.filter((f) => ["beobachten", "nachbereitung"].includes(phaseOf(f.incident.status))).length;
  const fixedWeek = found.filter((f) => {
    const t = parseStamp(f.incident.resolved)?.getTime();
    return t !== undefined && t > now - 7 * DAY;
  }).length;
  const longest = active
    .filter((f) => startOf(f.incident) !== null)
    .sort((a, b) => startOf(a.incident)! - startOf(b.incident)!)[0];

  const open = useMemo(
    () =>
      found
        .filter((f) => phaseOf(f.incident.status) !== "abgeschlossen")
        .sort(
          (a, b) =>
            prioRank(a.incident.priority) - prioRank(b.incident.priority) ||
            (startOf(a.incident) ?? Infinity) - (startOf(b.incident) ?? Infinity),
        ),
    [found],
  );
  const needle = query.trim().toLowerCase();
  const shown = open.filter(
    ({ incident: i }) =>
      (!status || phaseOf(i.status) === status) &&
      (!prio || i.priority.trim().toUpperCase() === prio) &&
      (!needle || `${i.number}\n${i.title}\n${i.systems}`.toLowerCase().includes(needle)),
  );
  const selected = open.find((f) => f.incident.pageId === chosen) ?? shown[0] ?? null;

  useEffect(() => {
    if (!selected) return setTimeline(null);
    let live = true;
    const pageId = selected.incident.pageId;
    setTimeline({ pageId, entries: null });
    Promise.resolve()
      .then(() => readPage(pageId))
      .then(
        (md) => live && setTimeline({ pageId, entries: timelineOf(md ?? "") }),
        () => live && setTimeline({ pageId, entries: [] }),
      );
    return () => {
      live = false;
    };
  }, [selected?.incident.pageId, reload]);

  const phaseCounts: [string, number][] = PHASES.map((p) => [p.id, found.filter((f) => phaseOf(f.incident.status) === p.id).length]);
  const prioCounts = PRIORITIES.map((p) => [p, open.filter((f) => f.incident.priority.trim().toUpperCase() === p).length] as const);
  const maxPrio = Math.max(1, ...prioCounts.map(([, n]) => n));

  // Runbooks for the systems of open incidents first.
  const affected = new Set(open.flatMap((f) => f.incident.systems.split(/[,;]/).map((s) => s.trim().toLowerCase()).filter(Boolean)));
  const goodRunbooks = [...runbooks]
    .sort(
      (a, b) =>
        Number(b.systems.some((s) => affected.has(s.toLowerCase()))) - Number(a.systems.some((s) => affected.has(s.toLowerCase()))) ||
        b.uses - a.uses ||
        a.title.localeCompare(b.title, "de"),
    )
    .slice(0, 4);

  const openPage = (bookId: string, pageId: string) => requestLeave(() => openBook(bookId, pageId));

  return (
    <div className="ov">
      <div className="ov-head">
        <span className="lib-header-icon">
          <Siren size={30} strokeWidth={1.4} />
        </span>
        <div>
          <h1>Incidents</h1>
          <p>Störungen, Ausfälle und Beeinträchtigungen aller Incident-Bücher auf einen Blick.</p>
        </div>
        <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
          <Plus size={18} />
          Incident erstellen
        </button>
      </div>

      {failed.length > 0 && (
        <div className="shelf-error" role="alert">
          <span>Nicht lesbar: {failed.map((id) => books.find((b) => b.id === id)?.title ?? id).join(", ")}. Die übrigen Incident-Bücher sind vollständig.</span>
        </div>
      )}
      {error && (
        <div className="shelf-error" role="alert">
          <span>{error}</span>
          <button type="button" aria-label="Meldung schließen" onClick={() => setError(null)}>
            ×
          </button>
        </div>
      )}

      <div className="ov-kpis">
        <Kpi label="Aktiv" Icon={CircleAlert} tone="red" value={active.length} note={fresh ? `+${fresh} seit 24 h` : "keine neuen seit 24 h"} />
        <Kpi label="Beobachten & Nachbereitung" Icon={Eye} tone="amber" value={watching} />
        <Kpi label="Behoben (7 Tage)" Icon={CircleCheck} tone="green" value={fixedWeek} />
        <Kpi
          label="Längste Störung"
          Icon={Clock}
          tone="grey"
          value={longest ? duration(now - startOf(longest.incident)!) : "–"}
          note={longest ? `${longest.incident.number} · ${longest.incident.title}` : "keine aktive Störung"}
        />
      </div>

      <div className="ov-main">
        <section className="ov-card ov-list" aria-label="Offene Incidents">
          <header>
            <h2>Offene Incidents ({open.length})</h2>
          </header>
          <div className="ov-filters">
            <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Status: alle offenen</option>
              {PHASES.filter((p) => p.id !== "abgeschlossen").map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <select aria-label="Priorität" value={prio} onChange={(e) => setPrio(e.target.value)}>
              <option value="">Priorität: alle</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <label className="ov-search">
              <Search size={15} />
              <input type="search" aria-label="Incident suchen" placeholder="Incident suchen …" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
          </div>
          {open.length === 0 ? (
            <p className="ov-empty">Keine offenen Incidents. 🎉</p>
          ) : (
            <table aria-label="Offene Incidents">
              <thead>
                <tr>
                  <th>Nr.</th>
                  <th>Titel</th>
                  <th>Priorität</th>
                  <th>Status</th>
                  <th>Verantwortlich</th>
                  <th>Beginn</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(({ bookId, incident: i }) => {
                  const p = i.priority.trim().toUpperCase();
                  return (
                    <tr
                      key={i.pageId}
                      tabIndex={0}
                      aria-selected={selected?.incident.pageId === i.pageId}
                      className={`prio-row prio-${(PRIORITIES as readonly string[]).includes(p) ? p.toLowerCase() : "none"}${selected?.incident.pageId === i.pageId ? " chosen" : ""}`}
                      onClick={() => setChosen(i.pageId)}
                      onDoubleClick={() => openPage(bookId, i.pageId)}
                      onKeyDown={(e) => e.key === "Enter" && openPage(bookId, i.pageId)}
                    >
                      <td>{i.number}</td>
                      <td>
                        <strong>{i.title}</strong>
                        {i.systems && <small>{i.systems}</small>}
                      </td>
                      <td>{p ? <span className={`ov-prio prio-${p.toLowerCase()}`}>{p}</span> : "–"}</td>
                      <td>
                        <span className={`ov-phase ${phaseOf(i.status)}`}>{phaseLabel(i.status)}</span>
                      </td>
                      <td>{i.lead || "–"}</td>
                      <td>{i.start ? showStamp(i.start) : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        {selected && (
          <section className="ov-card ov-timeline" aria-label={`Timeline ${selected.incident.number}`}>
            <header>
              <h2>{selected.incident.number} – Timeline</h2>
              <button type="button" className="home-more" onClick={() => openPage(selected.bookId, selected.incident.pageId)}>
                Zum Incident <ArrowRight size={14} />
              </button>
            </header>
            {timeline?.entries === null || timeline?.pageId !== selected.incident.pageId ? (
              <p className="ov-empty">Lädt …</p>
            ) : timeline.entries.length === 0 ? (
              <p className="ov-empty">Noch keine Einträge in der Zeitlinie.</p>
            ) : (
              <ol className="ov-steps">
                {timeline.entries.slice(-5).map((e, n) => (
                  <li key={n} className={e.important ? "important" : ""}>
                    <time>{e.time.split(" ").pop()}</time>
                    <div>
                      <strong>{e.text}</strong>
                      <small>
                        {e.user}
                        {e.kind ? ` · ${KINDS.find((k) => k.id === e.kind)?.label ?? e.kind}` : ""}
                      </small>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
      </div>

      <div className="ov-lower">
        <section className="ov-card" aria-label="Status-Übersicht">
          <header>
            <h2>Status-Übersicht</h2>
          </header>
          <div className="ov-status">
            <StatusRing counts={phaseCounts} total={found.length} />
            <ul>
              {phaseCounts.map(([id, n]) => (
                <li key={id}>
                  <span className="ov-dot" style={{ background: PHASE_COLOR[id] }} />
                  {phaseLabel(id)}
                  <b>{n}</b>
                </li>
              ))}
            </ul>
          </div>
        </section>
        <section className="ov-card" aria-label="Priorität der offenen">
          <header>
            <h2>Nach Priorität</h2>
          </header>
          <ul className="ov-bars" aria-label="Nach Priorität">
            {prioCounts.map(([p, n]) => (
              <li key={p}>
                <span>{p}</span>
                <span className="ov-bar">
                  <span className={`prio-${p.toLowerCase()}`} style={{ width: `${(n / maxPrio) * 100}%` }} />
                </span>
                <b>{n}</b>
              </li>
            ))}
          </ul>
        </section>
        {goodRunbooks.length > 0 && (
          <section className="ov-card" aria-label="Passende Runbooks">
            <header>
              <h2>Passende Runbooks</h2>
            </header>
            <ul className="home-list">
              {goodRunbooks.map((r) => (
                <li key={r.pageId}>
                  <button type="button" className="home-row" onClick={() => openPage(bookOfPage(r.pageId), r.pageId)}>
                    <BookOpen size={17} strokeWidth={1.5} />
                    <span className="home-text">
                      <strong>{r.title}</strong>
                      {r.systems.length > 0 && <small>{r.systems.join(", ")}</small>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {creating && (
        <NewIncidentDialog
          books={books.map((b) => ({ id: b.id, title: b.title }))}
          onCancel={() => setCreating(false)}
          onCreate={(title, priority, systems, bookId) => {
            setCreating(false);
            const target = bookId ?? books[0]?.id;
            if (!target) return;
            createIncident(target, title, priority, systems).then(
              (pageId) => openPage(target, pageId),
              (e) => setError(`Incident nicht angelegt: ${errText(e)}`),
            );
          }}
        />
      )}
    </div>
  );
}
