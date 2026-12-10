import { requestJump } from "../search/jump";
import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarClock, Check, NotebookPen, Paperclip, Plus } from "lucide-react";
import { addServer, appendLog, completeTask, createLogbook, logbookOverview, planMaintenance, teamMembers } from "../api/shelf";
import type { LogEntry, LogbookOverview as Data } from "../api/types";
import { EntryComposer } from "../incident/EntryComposer";
import { useApp, useShelfChanged } from "../state/AppState";
import { PromptDialog } from "../ui/PromptDialog";
import { LibraryHeader } from "../shelf/LibraryPages";
import { LOG_KINDS } from "./logbook";
import { MaintenanceDialog } from "./MaintenanceDialog";
import { daysUntil, dueOf, dueText, maintenanceLabel } from "./maintenance";
import "../incident/incident.css";
import "./logbook.css";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** The kind's id from its label (for the coloured dot). */
const kindId = (label: string | null) => LOG_KINDS.find((k) => k.label === label)?.id ?? "note";

/** The periods of the history: the newest hundred, or every entry since a point in time. */
const PERIODS = [
  { id: "neu", label: "Neueste", hours: 0 },
  { id: "24h", label: "Letzte 24 Stunden", hours: 24 },
  { id: "7d", label: "Letzte 7 Tage", hours: 24 * 7 },
  { id: "30d", label: "Letzte 30 Tage", hours: 24 * 30 },
  { id: "alle", label: "Alles", hours: Infinity },
] as const;
type Period = (typeof PERIODS)[number]["id"];
const two = (n: number) => String(n).padStart(2, "0");
/** "yyyy-mm-dd HH:MM" of the period's start (null: the newest hundred). */
export function periodStart(period: Period, now = new Date()): string | null {
  const hours = PERIODS.find((p) => p.id === period)?.hours ?? 0;
  if (!hours) return null;
  if (hours === Infinity) return "0000";
  const d = new Date(now.getTime() - hours * 3600_000);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** Maintenance due within this many days shows in the overview. */
const SOON = 14;

/**
 * Logbuch: enter something for a server right away, see every server with its last entry,
 * and the newest entries of all servers.
 */
export function LogbookOverview({ onError }: { onError(message: string): void }) {
  const { openBook, requestLeave, shelfPath, team } = useApp();
  const [data, setData] = useState<Data | null>(null);
  const [server, setServer] = useState<string>("");
  const [filter, setFilter] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>("neu");
  const periodRef = useRef(period);
  periodRef.current = period;
  /** The servers whose entries the history shows (none chosen: all). */
  const [onlyServers, setOnlyServers] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [people, setPeople] = useState<string[]>([]);
  useEffect(() => {
    if (!planning) return;
    let live = true;
    Promise.resolve()
      .then(teamMembers)
      .then(
        (p) => live && setPeople(p ?? []),
        () => {},
      );
    return () => {
      live = false;
    };
  }, [planning]);

  // Only the newest answer counts (on a team folder an older one may come back later).
  const asked = useRef(0);
  const load = useCallback(() => {
    const n = ++asked.current;
    logbookOverview(periodStart(periodRef.current)).then(
      (d) => {
        if (n !== asked.current) return;
        setData(d);
        // The first server is chosen once; what is chosen stays, whatever comes before it later.
        setServer((s) => s || d.servers[0]?.pageId || "");
      },
      (e) => n === asked.current && onError(errText(e)),
    );
  }, [onError]);
  useEffect(load, [load, period]);
  // Changes elsewhere on the shelf leave the logbooks alone; a burst of changes reads once.
  const later = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(later.current), []);
  const bookIds = useRef<string[]>([]);
  bookIds.current = data?.books.map((b) => b.id) ?? [];
  useShelfChanged((ids) => {
    const known = bookIds.current;
    if (known.length > 0 && ids.length > 0 && !ids.some((id) => known.some((b) => id === b || id.startsWith(`${b}/`)))) return;
    clearTimeout(later.current);
    later.current = setTimeout(load, 400);
  });

  const servers = data?.servers ?? [];
  const chosen = servers.find((s) => s.pageId === server) ?? servers[0];
  const open = (bookId: string, pageId: string, entry?: LogEntry) =>
    requestLeave(() => {
      openBook(bookId, pageId);
      // Right at the entry: its time, who, and the first words say which one.
      if (entry) {
        const words = entry.text
          .replace(/[[\]()!*_`]/g, " ")
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 10)
          .join(" ");
        requestJump(pageId, `${entry.time} ${entry.user} ${words}`);
      }
    });

  if (data && data.books.length === 0) {
    return (
      <div className="lib-page logbook-page">
        <LibraryHeader
          icon={<NotebookPen size={30} strokeWidth={1.4} />}
          title="Logbuch"
          subtitle="Was an welchem Server wann gemacht wurde, mit Screenshots und Dateien."
        />
        <section className="lib-card">
          <p>
            Noch kein Server-Logbuch. Es bekommt für jeden Server eine Seite; Einträge stehen dort mit Datum, Uhrzeit und Namen, der neueste
            oben.
          </p>
          <button
            type="button"
            className="btn-primary"
            onClick={() => void createLogbook("Server-Logbuch").then(load, (e) => onError(`Nicht angelegt: ${errText(e)}`))}
          >
            Server-Logbuch anlegen
          </button>
        </section>
      </div>
    );
  }

  // Due soon or overdue, the most urgent first.
  const due = (data?.maintenance ?? [])
    .map((m) => {
      const d = dueOf(m.text);
      return { ...m, days: d ? daysUntil(d) : null };
    })
    .filter((m): m is typeof m & { days: number } => m.days !== null && m.days <= SOON)
    .sort((a, b) => a.days - b.days || a.server.localeCompare(b.server));
  const done = (m: (typeof due)[number]) =>
    void completeTask({ area: team?.area ?? "privat", pageId: m.pageId, line: m.line, text: m.text }).then(load, (e) =>
      onError(`Nicht abgehakt: ${errText(e)}`),
    );

  const shown = (data?.recent ?? []).filter((e) => (!filter || e.kind === filter) && (onlyServers.size === 0 || onlyServers.has(e.pageId)));
  const toggleServer = (pageId: string) =>
    setOnlyServers((s) => {
      const next = new Set(s);
      if (next.has(pageId)) next.delete(pageId);
      else next.add(pageId);
      return next;
    });

  return (
    <div className="lib-page logbook-page">
      <LibraryHeader
        icon={<NotebookPen size={30} strokeWidth={1.4} />}
        title="Logbuch"
        subtitle="Was an welchem Server wann gemacht wurde, mit Screenshots und Dateien."
        action={
          <button type="button" className="btn-secondary" onClick={() => setAdding(true)}>
            <Plus size={15} /> Server hinzufügen
          </button>
        }
      />

      <section className="lib-card logbook-quick">
        <div className="logbook-quick-head">
          <label>
            <span>Server</span>
            <select
              aria-label="Server"
              value={chosen?.pageId ?? ""}
              onChange={(e) => setServer(e.target.value)}
              disabled={servers.length === 0}
            >
              {servers.map((s) => (
                <option key={s.pageId} value={s.pageId}>
                  {s.title}
                  {data && data.books.length > 1 ? ` (${data.books.find((b) => b.id === s.bookId)?.title ?? ""})` : ""}
                </option>
              ))}
            </select>
          </label>
          {chosen && (
            <button type="button" className="btn-secondary" onClick={() => setPlanning(true)}>
              <CalendarClock size={15} /> Wartung planen…
            </button>
          )}
        </div>
        {chosen ? (
          <EntryComposer
            // Each server keeps its own draft.
            key={chosen.pageId}
            draftKey={`${shelfPath ?? ""}|log:${chosen.pageId}`}
            bookId={chosen.bookId}
            kinds={LOG_KINDS}
            label={`Neuer Eintrag im Logbuch von ${chosen.title}`}
            placeholder={`Was wurde an ${chosen.title} gemacht? Enter trägt es mit Datum, Uhrzeit und Namen ein. Strg+V fügt einen Screenshot an, Dateien per Büroklammer oder hineinziehen.`}
            submit={async (text, kind, _important, at) => {
              await appendLog(chosen.pageId, text, LOG_KINDS.find((k) => k.id === kind)?.label ?? null, at);
              load();
            }}
            onError={onError}
          />
        ) : (
          <p className="logbook-empty">Noch keine Server. „Server hinzufügen“ legt für jeden eine Seite an.</p>
        )}
      </section>

      {due.length > 0 && (
        <section className="lib-card logbook-maintenance" aria-label="Fällige Wartung">
          <h2>Fällige Wartung</h2>
          <ul>
            {due.map((m) => (
              <li key={`${m.pageId}|${m.line}|${m.text}`}>
                <strong>{m.server}</strong>
                <button type="button" className="maintenance-what" title={m.text} onClick={() => open(m.bookId, m.pageId)}>
                  {maintenanceLabel(m.text) || m.text}
                </button>
                <span className={`maintenance-due${m.days < 0 ? " overdue" : ""}`}>{dueText(m.days)}</span>
                <button
                  type="button"
                  className="btn-secondary"
                  aria-label={`${maintenanceLabel(m.text)} an ${m.server} erledigt`}
                  onClick={() => done(m)}
                >
                  <Check size={14} /> Erledigt
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {servers.length > 0 && (
        <section className="logbook-servers" aria-label="Alle Server">
          {servers.map((s) => (
            <button key={s.pageId} type="button" className="logbook-server" onClick={() => open(s.bookId, s.pageId)}>
              <strong>{s.title}</strong>
              {s.last ? (
                <>
                  <span className="logbook-server-last">
                    <span className={`kind-dot tl-${kindId(s.last.kind)}`} aria-hidden />
                    <span>{s.last.time}</span>
                    {s.last.kind && <span>· {s.last.kind}</span>}
                  </span>
                  <span className="logbook-server-text">{s.last.text || (s.last.attachments ? "Anhang" : "")}</span>
                </>
              ) : (
                <span className="logbook-server-last">noch kein Eintrag</span>
              )}
              <small>{s.count === 1 ? "1 Eintrag" : `${s.count} Einträge`}</small>
            </button>
          ))}
        </section>
      )}

      {((data?.recent.length ?? 0) > 0 || period !== "neu") && (
        <section className="lib-card logbook-recent">
          <div className="logbook-recent-head">
            <h2>{period === "neu" ? "Neueste Einträge" : "Verlauf"}</h2>
            <select aria-label="Zeitraum" value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
              {PERIODS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <span className="logbook-count">{shown.length === 1 ? "1 Eintrag" : `${shown.length} Einträge`}</span>
            <div className="logbook-filter">
              <button type="button" className={!filter ? "on" : ""} aria-pressed={!filter} onClick={() => setFilter(null)}>
                Alle
              </button>
              {LOG_KINDS.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  className={`kind-${k.id}${filter === k.label ? " on" : ""}`}
                  aria-pressed={filter === k.label}
                  onClick={() => setFilter(filter === k.label ? null : k.label)}
                >
                  <span className="kind-dot" aria-hidden />
                  {k.label}
                </button>
              ))}
            </div>
          </div>
          {servers.length > 1 && (
            <div className="logbook-server-filter" role="group" aria-label="Server im Verlauf">
              {servers.map((s) => (
                <button
                  key={s.pageId}
                  type="button"
                  aria-pressed={onlyServers.has(s.pageId)}
                  className={onlyServers.has(s.pageId) ? "on" : ""}
                  onClick={() => toggleServer(s.pageId)}
                >
                  {s.title}
                </button>
              ))}
            </div>
          )}
          {shown.length === 0 && (
            <p className="logbook-none">
              {period === "neu"
                ? "Unter den neuesten Einträgen ist keiner dafür; ein Zeitraum sucht weiter zurück."
                : "Keine Einträge in diesem Zeitraum."}
            </p>
          )}
          <ul aria-label="Neueste Einträge">
            {shown.map((e: LogEntry, i) => (
              <li key={`${e.pageId}|${e.at}|${i}`}>
                <button type="button" onClick={() => open(e.bookId, e.pageId, e)}>
                  <span className={`kind-dot tl-${kindId(e.kind)}`} aria-hidden />
                  <span className="logbook-time">{e.time}</span>
                  <strong>{e.server}</strong>
                  <span className="logbook-text">
                    {e.kind && <em>{e.kind} · </em>}
                    {e.text}
                  </span>
                  {e.attachments && <Paperclip size={13} aria-label="mit Anhang" />}
                  <span className="logbook-user">{e.user}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {planning && chosen && (
        <MaintenanceDialog
          server={chosen.title}
          people={people}
          onCancel={() => setPlanning(false)}
          onSubmit={(task) => {
            setPlanning(false);
            void planMaintenance(chosen.pageId, task).then(load, (e) => onError(`Wartung nicht geplant: ${errText(e)}`));
          }}
        />
      )}

      {adding && (
        <PromptDialog
          heading="Server hinzufügen"
          detail={
            data && data.books.length > 1
              ? `In „${data.books.find((b) => b.id === (chosen?.bookId ?? data.books[0].id))?.title}“ (das Logbuch des gewählten Servers)`
              : undefined
          }
          placeholder="Name des Servers, z. B. DC01"
          submitLabel="Hinzufügen"
          onCancel={() => setAdding(false)}
          onSubmit={(name) => {
            setAdding(false);
            const book = chosen?.bookId ?? data?.books[0]?.id;
            if (!book) return;
            void addServer(book, name).then(
              (id) => {
                setServer(id);
                load();
              },
              (e) => onError(`Server nicht hinzugefügt: ${errText(e)}`),
            );
          }}
        />
      )}
    </div>
  );
}
