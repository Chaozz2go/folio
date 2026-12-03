import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Activity, BookOpen, CircleAlert, ListChecks, MessageSquare, Users } from "lucide-react";
import { activityLog, completeTask, myTasks, pageLocks, teamChanges, teamMembers } from "../api/shelf";
import type { ActivityEntry, BookSummary, LockInfo, MyTask, TeamChange } from "../api/types";
import { useApp, useShelfChanged } from "../state/AppState";
import { relativeTime } from "../ui/time";
import { BookCover } from "./BookCover";
import { groupOf, TASKS_CHANGED } from "./TasksPage";
import "./home.css";
import "../incident/overview.css";
import "./team-page.css";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const WEEK = 7 * 86_400_000;
const clean = (s: string) => s.replace(/^\d+\s+/, "").replace(/\.[A-Za-z0-9]{1,5}$/, "");

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** "Regal/Buch/01 Kapitel/02 Seite.md" → "Seite" and where it is ("Buch › Kapitel"). */
function readTarget(id: string): { title: string; where: string } {
  const parts = id.split("/").filter(Boolean);
  const title = clean(parts[parts.length - 1] ?? id);
  const isPage = /\.[A-Za-z0-9]{1,5}$/.test(id);
  const where = (isPage ? parts.slice(-3, -1) : parts.slice(-2, -1)).map(clean).join(" › ");
  return { title, where };
}

function Card({ title, Icon, children, wide }: { title: string; Icon: typeof Users; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`home-card${wide ? " wide" : ""}`} aria-label={title}>
      <header>
        <Icon size={20} strokeWidth={1.6} />
        <h2>{title}</h2>
      </header>
      {children}
    </section>
  );
}

function Kpi({ label, value, note, Icon }: { label: string; value: ReactNode; note?: string; Icon: typeof Users }) {
  return (
    <div className="ov-kpi grey team-kpi" role="group" aria-label={label}>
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

/** The team: who is in it, what they work on, what is open. Only real data (no photos, no presence). */
export function TeamPage({ books }: { books: BookSummary[] }) {
  const { openBook, requestLeave, team } = useApp();
  const inTeam = team?.area === "team";
  const me = team?.userName ?? "";
  const [members, setMembers] = useState<string[]>([]);
  const [locks, setLocks] = useState<LockInfo[]>([]);
  const [tasks, setTasks] = useState<MyTask[]>([]);
  const [log, setLog] = useState<ActivityEntry[]>([]);
  const [changes, setChanges] = useState<TeamChange[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useShelfChanged(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setReload((n) => n + 1), 1000);
  });
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  useEffect(() => {
    if (!inTeam) return;
    let live = true;
    const later = <T,>(f: () => Promise<T>) => Promise.resolve().then(f);
    later(teamMembers).then((m) => live && setMembers(m ?? []), () => {});
    later(pageLocks).then((l) => live && setLocks(l ?? []), () => {});
    later(myTasks).then((t) => live && setTasks((t ?? []).filter((x) => x.area === "team")), () => {});
    later(() => activityLog(7)).then((e) => live && setLog(e ?? []), () => {});
    later(() => teamChanges(7)).then((c) => live && setChanges(c ?? []), () => {});
    return () => {
      live = false;
    };
  }, [inTeam, reload]);

  const people = useMemo(() => {
    const others = members.filter((m) => m !== me).sort((a, b) => a.localeCompare(b, "de"));
    return me ? [me, ...others] : others;
  }, [members, me]);
  const editing = (name: string) => locks.find((l) => l.user === name);

  const open = (bookId: string, pageId?: string) => requestLeave(() => (pageId ? openBook(bookId, pageId) : openBook(bookId)));
  const bookOfPage = (pageId: string) => pageId.split("/").slice(0, -2).join("/");

  const taskKey = (t: MyTask) => `${t.pageId}|${t.line}`;
  const tick = async (t: MyTask) => {
    if (busy) return;
    setBusy(taskKey(t));
    try {
      await completeTask(t);
      setTasks((old) => old.filter((x) => taskKey(x) !== taskKey(t)));
      window.dispatchEvent(new CustomEvent(TASKS_CHANGED));
    } catch (e) {
      setError(`Aufgabe nicht abgehakt: ${errText(e)}`);
    } finally {
      setBusy(null);
    }
  };

  if (!inTeam)
    return (
      <div className="lib-empty">
        <Users size={28} strokeWidth={1.3} />
        <p>Die Team-Seite gibt es nur im Team-Bereich. Wechsle oben links auf „Team“.</p>
      </div>
    );

  const now = Date.now();
  const changedWeek = books.filter((b) => (b.modified ?? 0) > now - WEEK).length;
  const urgent = tasks.filter((t) => ["late", "today"].includes(groupOf(t))).length;
  const incidents = books.reduce((n, b) => n + (b.kind === "incident" ? (b.openIncidents ?? 0) : 0), 0);
  const recentBooks = [...books].sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0)).slice(0, 6);
  const comments = changes.filter((c) => c.kind === "kommentiert").slice(0, 4);

  return (
    <div className="home team-page">
      <div className="home-hello">
        <div>
          <h1>Team</h1>
          <p>Gemeinsam dokumentieren, planen und Vorfälle lösen.</p>
        </div>
      </div>
      {error && (
        <div className="shelf-error" role="alert">
          <span>{error}</span>
          <button type="button" aria-label="Meldung schließen" onClick={() => setError(null)}>
            ×
          </button>
        </div>
      )}
      <div className="team-top">
        <Card title="Team-Mitglieder" Icon={Users}>
          <ul className="team-members">
            {people.map((name) => {
              const lock = editing(name);
              return (
                <li key={name} title={name}>
                  <span className={`home-initials${lock ? " busy" : ""}`} aria-hidden="true">
                    {initials(name)}
                  </span>
                  <span className="home-text">
                    <strong>{name === me ? `${name} (du)` : name}</strong>
                    {lock && <small>bearbeitet gerade „{readTarget(lock.pageId).title}“</small>}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
        <div className="team-kpis">
          <Kpi label="Gemeinsame Bücher" Icon={BookOpen} value={books.length} note={`${changedWeek} diese Woche geändert`} />
          <Kpi label="Meine offenen Aufgaben" Icon={ListChecks} value={tasks.length} note={`${urgent} fällig oder überfällig`} />
          <Kpi label="Aktive Incidents" Icon={CircleAlert} value={incidents} />
        </div>
      </div>
      <div className="home-grid">
        {recentBooks.length > 0 && (
          <Card title="Gemeinsame Bücher" Icon={BookOpen} wide>
            <div className="home-books">
              {recentBooks.map((b) => (
                <button type="button" key={b.id} className="home-book" aria-label={b.title} title={b.title} onClick={() => open(b.id)}>
                  <span className="home-cover">
                    <BookCover book={b} size="large" favorite={b.favorite} />
                  </span>
                  <span>{b.title}</span>
                </button>
              ))}
            </div>
          </Card>
        )}
        <Card title="Aktivität im Team" Icon={Activity}>
          {log.length === 0 ? (
            <p className="home-none">In den letzten 7 Tagen ist nichts protokolliert.</p>
          ) : (
            <ul className="home-list">
              {log.slice(0, 8).map((e, n) => {
                const t = readTarget(e.target);
                return (
                  <li key={`${e.at}|${n}`} className="home-row team-act">
                    <span className="home-initials" aria-hidden="true">
                      {initials(e.user)}
                    </span>
                    <span className="home-text">
                      <strong>
                        {e.user} hat „{t.title}“ {e.action}
                      </strong>
                      <small>
                        {t.where && `${t.where} · `}
                        {relativeTime(e.at)}
                      </small>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        {tasks.length > 0 && (
          <Card title="Meine Aufgaben im Team" Icon={ListChecks}>
            <ul className="home-list">
              {tasks.slice(0, 5).map((t) => {
                const g = groupOf(t);
                return (
                  <li key={taskKey(t)} className="home-task">
                    <input
                      type="checkbox"
                      aria-label={`${t.text} erledigt`}
                      checked={busy === taskKey(t)}
                      disabled={busy !== null}
                      onChange={() => void tick(t)}
                    />
                    <button type="button" onClick={() => open(t.bookId, t.pageId)}>
                      <span className="home-text">
                        <strong>{t.text}</strong>
                        <small>{t.bookTitle}</small>
                      </span>
                    </button>
                    {t.due && <span className={`home-due ${g}`}>{g === "late" ? "Überfällig" : g === "today" ? "Heute" : t.due}</span>}
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
        {comments.length > 0 && (
          <Card title="Letzte Kommentare" Icon={MessageSquare}>
            <ul className="home-list">
              {comments.map((c) => (
                <li key={`${c.pageId}|${c.at}|${c.user}`}>
                  <button type="button" className="home-row" onClick={() => open(c.bookId || bookOfPage(c.pageId), c.pageId)}>
                    <span className="home-initials" aria-hidden="true">
                      {initials(c.user)}
                    </span>
                    <span className="home-text">
                      <strong>
                        {c.user} hat „{c.pageTitle}“ kommentiert
                      </strong>
                      <small>{relativeTime(c.at)}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
