import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { activityLog } from "../api/shelf";
import type { ActivityEntry } from "../api/types";
import { dayAndTime } from "../ui/time";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** An id as people read it: "Allgemein/IT/01 Netz/02 Router.md" → "Allgemein › IT › Netz › Router". */
export function readable(id: string): string {
  return id
    .split("/")
    .filter(Boolean)
    .map((part) => part.replace(/^\d+\s+/, "").replace(/\.[A-Za-z0-9]{1,5}$/, ""))
    .join(" › ");
}

const RANGES = [
  { days: 7, label: "7 Tage" },
  { days: 30, label: "30 Tage" },
  { days: 365, label: "1 Jahr" },
];

/** Who did what in the open shelf, newest first; filtered by person, time and words. */
export function ActivityLog() {
  const [days, setDays] = useState(30);
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [person, setPerson] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    setError(null);
    Promise.resolve()
      .then(() => activityLog(days))
      .then(
        (list) => !cancelled && setEntries(list ?? []),
        (e) => !cancelled && setError(errText(e)),
      );
    return () => {
      cancelled = true;
    };
  }, [days]);

  const people = useMemo(() => [...new Set((entries ?? []).map((e) => e.user))].sort((a, b) => a.localeCompare(b, "de")), [entries]);
  const needle = query.trim().toLowerCase();
  const shown = (entries ?? []).filter(
    (e) =>
      (!person || e.user === person) &&
      (!needle || [e.action, e.target, readable(e.target), e.detail ?? "", e.user].some((x) => x.toLowerCase().includes(needle))),
  );

  return (
    <div className="activity">
      <div className="activity-filters">
        <label>
          <span>Person</span>
          <select aria-label="Person" value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">Alle</option>
            {people.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <div className="segmented" role="radiogroup" aria-label="Zeitraum">
          {RANGES.map((r) => (
            <button key={r.days} type="button" role="radio" aria-checked={days === r.days} onClick={() => setDays(r.days)}>
              {r.label}
            </button>
          ))}
        </div>
        <label className="activity-search">
          <Search size={14} />
          <input type="search" aria-label="Im Protokoll suchen" placeholder="Buch, Seite, Aktion …" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>
      {error && (
        <p className="lib-empty" role="alert">
          Protokoll nicht lesbar: {error}
        </p>
      )}
      {entries !== null && shown.length === 0 && !error && <p className="lib-empty">Keine Einträge in diesem Zeitraum.</p>}
      {shown.length > 0 && (
        <table className="activity-table" aria-label="Protokoll">
          <thead>
            <tr>
              <th>Wann</th>
              <th>Wer</th>
              <th>Was</th>
              <th>Wo</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((e, i) => (
              <tr key={`${e.at}-${e.user}-${i}`}>
                <td className="activity-when">{dayAndTime(e.at)}</td>
                <td>{e.user}</td>
                <td>{e.action}</td>
                <td>
                  <span title={e.target}>{readable(e.target)}</span>
                  {e.detail && <small className="activity-detail"> {e.detail}</small>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="lib-note">
        Jeder Rechner schreibt sein eigenes Protokoll in den Regal-Ordner (versteckter Ordner <code>.buchapp/protokoll</code>); Folio
        zeigt alle zusammen. Bearbeitungen einer Seite stehen höchstens alle 10 Minuten darin.
      </p>
    </div>
  );
}
