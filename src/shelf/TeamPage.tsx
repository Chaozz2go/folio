import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Activity, BookOpen, CircleAlert, ListChecks, MessageSquare, Users, UsersRound } from "lucide-react";
import { LibraryHeader } from "./LibraryPages";
import { activityLog, completeTask, myTasks, pageLocks, teamMembers } from "../api/shelf";
import type { ActivityEntry, BookSummary, LockInfo, MyTask } from "../api/types";
import { useApp, useShelfChanged } from "../state/AppState";
import { relativeTime } from "../ui/time";
import { BookCover } from "./BookCover";
import { bookClicks } from "./bookClicks";
import { bookOfPage } from "./ids";
import { groupOf, TASKS_CHANGED } from "./TasksPage";
import "./home.css";
import "../incident/overview.css";
import "./team-page.css";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const WEEK = 7 * 86_400_000;
/** A lock without a heartbeat for this long is gone (as in the backend). */
const STALE_MS = 2 * 60_000;
/** How often the locks are read again (they change without any page changing). */
const LOCKS_EVERY_MS = 30_000;
const same = (a: string, b: string) => a.trim().toLocaleLowerCase("de") === b.trim().toLocaleLowerCase("de");

/** A logged action as a sentence: "Tom hat das Regal „IT“ umbenannt (→ Technik)". */
export function sentence(e: ActivityEntry, title: string): string {
  const to = e.detail ? ` (${e.detail})` : "";
  switch (e.action) {
    case "angelegt":
    case "geändert":
    case "gelöscht":
    case "verschoben":
    case "wiederhergestellt":
    case "kommentiert":
    case "in den anderen Bereich verschoben":
      return `${e.user} hat „${title}“ ${e.action}`;
    case "umbenannt":
      return `${e.user} hat „${title}“ umbenannt${to}`;
    case "in Regal gestellt":
      return `${e.user} hat „${title}“ in ein Regal gestellt${to}`;
    case "Kommentar gelöscht":
      return `${e.user} hat einen Kommentar auf „${title}“ gelöscht`;
    case "Sicherung eingespielt":
      return `${e.user} hat die Sicherung „${title}“ eingespielt`;
    case "ältere Version zurückgeholt":
      return `${e.user} hat eine ältere Version von „${title}“ zurückgeholt`;
    case "Regal umbenannt":
      return `${e.user} hat das Regal „${title}“ umbenannt${to}`;
    case "Regal entfernt":
      return `${e.user} hat das Regal „${title}“ entfernt`;
    default:
      return `${e.user}: ${e.action} – „${title}“`;
  }
}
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
export function TeamPage({ books, onBookMenu }: { books: BookSummary[]; onBookMenu?(book: BookSummary, x: number, y: number): void }) {
  const { openBook, requestLeave, team } = useApp();
  const inTeam = team?.area === "team";
  const me = team?.userName ?? "";
  const [members, setMembers] = useState<string[]>([]);
  const [locks, setLocks] = useState<LockInfo[]>([]);
  const [tasks, setTasks] = useState<MyTask[]>([]);
  const [log, setLog] = useState<ActivityEntry[]>([]);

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
    later(myTasks).then(
      (t) => live && setTasks((t ?? []).filter((x) => x.area === "team")),
      () => {},
    );
    later(() => activityLog(7)).then(
      (e) => live && setLog(e ?? []),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [inTeam, reload]);
  // The members once; the locks on their own clock (taking and freeing one changes no page).
  useEffect(() => {
    if (!inTeam) return;
    let live = true;
    Promise.resolve()
      .then(teamMembers)
      .then(
        (m) => live && setMembers(m ?? []),
        () => {},
      );
    const readLocks = () =>
      Promise.resolve()
        .then(pageLocks)
        .then(
          (l) => live && setLocks(l ?? []),
          () => {},
        );
    void readLocks();
    const every = setInterval(() => void readLocks(), LOCKS_EVERY_MS);
    return () => {
      live = false;
      clearInterval(every);
    };
  }, [inTeam]);

  const now = Date.now();
  const liveLocks = locks.filter((l) => l.beat > now - STALE_MS);
  const people = useMemo(() => {
    // Everybody once (names in any spelling), also who holds a lock but has no person file yet.
    const all: string[] = [];
    for (const name of [...members, ...liveLocks.map((l) => l.user)]) {
      if (name.trim() && !same(name, me) && !all.some((n) => same(n, name))) all.push(name);
    }
    all.sort((a, b) => a.localeCompare(b, "de"));
    return me ? [me, ...all] : all;
  }, [members, me, liveLocks.map((l) => l.user).join("\n")]);
  const editing = (name: string) => liveLocks.find((l) => same(l.user, name));

  const open = (bookId: string, pageId?: string) => requestLeave(() => (pageId ? openBook(bookId, pageId) : openBook(bookId)));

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

  const changedWeek = books.filter((b) => (b.modified ?? 0) > now - WEEK).length;
  const urgent = tasks.filter((t) => ["late", "today"].includes(groupOf(t))).length;
  const incidents = books.reduce((n, b) => n + (b.kind === "incident" ? (b.openIncidents ?? 0) : 0), 0);
  const recentBooks = [...books].sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0)).slice(0, 6);
  const comments = log.filter((e) => e.action === "kommentiert").slice(0, 4);

  return (
    <div className="home team-page">
      <LibraryHeader
        icon={<UsersRound size={30} strokeWidth={1.4} />}
        title="Team-Übersicht"
        subtitle="Gemeinsam dokumentieren, planen und Vorfälle lösen."
      />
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
                    {lock && (
                      <small title={lock.pageId === "*" ? undefined : lock.pageId}>
                        {lock.pageId === "*" ? "spielt gerade eine Sicherung ein" : `bearbeitet gerade „${readTarget(lock.pageId).title}“`}
                      </small>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
        <div className="team-kpis">
          <Kpi label="Gemeinsame Bücher" Icon={BookOpen} value={books.length} note={`${changedWeek} in den letzten 7 Tagen geändert`} />
          <Kpi label="Meine offenen Aufgaben" Icon={ListChecks} value={tasks.length} note={`${urgent} fällig oder überfällig`} />
          <Kpi label="Aktive Incidents" Icon={CircleAlert} value={incidents} />
        </div>
      </div>
      <div className="home-grid">
        {recentBooks.length > 0 && (
          <Card title="Gemeinsame Bücher" Icon={BookOpen} wide>
            <div className="home-books">
              {recentBooks.map((b) => (
                <button
                  type="button"
                  key={b.id}
                  className="home-book"
                  aria-label={b.title}
                  title={`${b.title} – Strg+Klick: in neuem Tab`}
                  {...bookClicks(
                    b,
                    (id) => open(id),
                    (id) => openBook(id, null, { newTab: true }),
                    onBookMenu,
                  )}
                >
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
                      <strong title={sentence(e, t.title)}>{sentence(e, t.title)}</strong>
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
              {comments.map((c) => {
                const t = readTarget(c.target);
                return (
                  <li key={`${c.target}|${c.at}|${c.user}`}>
                    <button type="button" className="home-row" onClick={() => open(bookOfPage(c.target), c.target)}>
                      <span className="home-initials" aria-hidden="true">
                        {initials(c.user)}
                      </span>
                      <span className="home-text">
                        <strong>
                          {c.user} hat „{t.title}“ kommentiert
                        </strong>
                        <small>
                          {t.where && `${t.where} · `}
                          {relativeTime(c.at)}
                        </small>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
