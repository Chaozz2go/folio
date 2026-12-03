import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowRight, BookOpen, Clock, FileText, ListChecks, Plus, TriangleAlert, Users } from "lucide-react";
import { activityLog, completeTask, listIncidents, myTasks, teamChanges } from "../api/shelf";
import type { ActivityEntry, BookSummary, Incident, MyTask, TeamChange } from "../api/types";
import { useApp, useShelfChanged, type ShelfSection } from "../state/AppState";
import { recentPages, type RecentPage } from "../ui/recent";
import { relativeTime } from "../ui/time";
import { BookCover } from "./BookCover";
import { groupOf, TASKS_CHANGED } from "./TasksPage";
import { duration, parseStamp, phaseLabel, phaseOf } from "../incident/incident";
import "./home.css";

/** "Guten Morgen" until 11, "Guten Tag" until 18, else "Guten Abend". */
export function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h >= 4 && h < 11) return "Guten Morgen";
  if (h >= 11 && h < 18) return "Guten Tag";
  return "Guten Abend";
}

/** "Allgemein/IT/01 Netz/02 Router.md" → its book, and "IT › Netz" to read. */
function placeOf(pageId: string): { bookId: string; crumb: string; title: string } {
  const parts = pageId.split("/");
  const clean = (s: string) => s.replace(/^\d+\s+/, "").replace(/\.[A-Za-z0-9]{1,5}$/, "");
  const bookId = parts.slice(0, -2).join("/");
  return { bookId, crumb: `${clean(parts[parts.length - 3] ?? "")} › ${clean(parts[parts.length - 2] ?? "")}`, title: clean(parts[parts.length - 1]) };
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

const ORDER = { late: 0, today: 1, week: 2, later: 3, none: 4 } as const;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

interface Props {
  books: BookSummary[];
  shelfPath: string | null;
  onNewBook(): void;
}

function Card({ title, Icon, more, wide, children }: { title: string; Icon: typeof Clock; more?: [string, () => void]; wide?: boolean; children: ReactNode }) {
  return (
    <section className={`home-card${wide ? " wide" : ""}`} aria-label={title}>
      <header>
        <Icon size={20} strokeWidth={1.6} />
        <h2>{title}</h2>
        {more && (
          <button type="button" className="home-more" onClick={more[1]}>
            {more[0]} <ArrowRight size={14} />
          </button>
        )}
      </header>
      {children}
    </section>
  );
}

/** The start page: where one left off, what is due and what happens — only real data, empty cards stay away. */
export function HomePage({ books, shelfPath, onNewBook }: Props) {
  const { openBook, openShelf, requestLeave, switchArea, team } = useApp();
  const area = team?.area ?? "privat";
  const me = team?.userName ?? "";
  const [tasks, setTasks] = useState<MyTask[]>([]);
  const [edits, setEdits] = useState<ActivityEntry[]>([]);
  const [incidents, setIncidents] = useState<{ bookId: string; incident: Incident }[]>([]);
  const [changes, setChanges] = useState<TeamChange[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  useShelfChanged(() => setReload((n) => n + 1));

  const incidentBooks = useMemo(() => books.filter((b) => b.kind === "incident").map((b) => b.id), [books]);
  useEffect(() => {
    let live = true;
    // Each card on its own: what fails (also at once) only leaves its card away.
    const later = <T,>(f: () => Promise<T>) => Promise.resolve().then(f);
    later(myTasks).then((t) => live && setTasks(t ?? []), () => {});
    later(() => activityLog(7)).then((e) => live && setEdits(e ?? []), () => {});
    if (area === "team") later(() => teamChanges(7)).then((c) => live && setChanges(c ?? []), () => {});
    else setChanges([]);
    // Every incident book on its own: one that cannot be read does not hide the others.
    Promise.all(
      incidentBooks.map((bookId) =>
        later(() => listIncidents(bookId)).then(
          (list) => (list ?? []).map((incident) => ({ bookId, incident })),
          () => [],
        ),
      ),
    ).then((all) => live && setIncidents(all.flat()));
    return () => {
      live = false;
    };
  }, [area, incidentBooks, shelfPath, reload]);

  const go = (section: ShelfSection) => requestLeave(() => openShelf(section));
  const open = (bookId: string, pageId?: string) => requestLeave(() => (pageId ? openBook(bookId, pageId) : openBook(bookId)));

  // Weiterlesen: the newest page of each book still on the shelf.
  const reading = useMemo(() => {
    const known = new Set(books.map((b) => b.id));
    const seen = new Set<string>();
    const list: RecentPage[] = [];
    for (const p of recentPages(shelfPath)) {
      if (!known.has(p.bookId) || seen.has(p.bookId)) continue;
      seen.add(p.bookId);
      list.push(p);
    }
    return list.slice(0, 3);
  }, [books, shelfPath]);
  const bookOf = (id: string) => books.find((b) => b.id === id);

  // Zuletzt bearbeitet: own page edits, each page once.
  const lastEdits = useMemo(() => {
    const seen = new Set<string>();
    return edits
      .filter((e) => e.user === me && (e.action === "geändert" || e.action === "angelegt") && e.target.endsWith(".md"))
      .filter((e) => !seen.has(e.target) && !!seen.add(e.target))
      .slice(0, 5);
  }, [edits, me]);

  const dueTasks = useMemo(() => [...tasks].sort((a, b) => ORDER[groupOf(a)] - ORDER[groupOf(b)]).slice(0, 4), [tasks]);
  const tick = async (t: MyTask) => {
    try {
      await completeTask(t);
      setTasks((old) => old.filter((x) => !(x.pageId === t.pageId && x.line === t.line)));
      window.dispatchEvent(new CustomEvent(TASKS_CHANGED));
    } catch (e) {
      setError(`Aufgabe nicht abgehakt: ${errText(e)}`);
    }
  };
  const openTask = (t: MyTask) =>
    requestLeave(() => {
      if (t.area !== area && switchArea) switchArea(t.area).then(() => openBook(t.bookId, t.pageId), (e) => setError(errText(e)));
      else openBook(t.bookId, t.pageId);
    });

  const active = useMemo(
    () =>
      incidents
        .filter(({ incident }) => phaseOf(incident.status) !== "abgeschlossen")
        .sort(
          (a, b) =>
            a.incident.priority.localeCompare(b.incident.priority) ||
            (parseStamp(a.incident.start)?.getTime() ?? 0) - (parseStamp(b.incident.start)?.getTime() ?? 0),
        )
        .slice(0, 4),
    [incidents],
  );

  const myBooks = useMemo(
    () =>
      [...books]
        .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || (b.modified ?? 0) - (a.modified ?? 0))
        .slice(0, 7),
    [books],
  );

  const firstName = me.split(/\s+/)[0];
  return (
    <div className="home">
      <div className="home-hello">
        <div>
          <h1>
            {greeting()}
            {firstName ? `, ${firstName}!` : "!"}
          </h1>
          <p>{area === "team" ? "Euer gemeinsames Regal: was ansteht und was sich getan hat." : "Dein Wissens- und Dokumentationsportal."}</p>
        </div>
        <button type="button" className="btn-primary" onClick={onNewBook}>
          <Plus size={18} />
          Neues Buch
        </button>
      </div>
      {error && (
        <div className="shelf-error" role="alert">
          <span>{error}</span>
          <button type="button" aria-label="Meldung schließen" onClick={() => setError(null)}>
            ×
          </button>
        </div>
      )}
      <div className="home-grid">
        {reading.length > 0 && (
          <Card title="Weiterlesen" Icon={BookOpen} wide>
            <div className="home-reading">
              {reading.map((p) => {
                const b = bookOf(p.bookId);
                return (
                  <button type="button" key={p.pageId} className="home-read" onClick={() => open(p.bookId, p.pageId)}>
                    {b && (
                      <span className="home-cover small">
                        <BookCover book={b} size="large" />
                      </span>
                    )}
                    <span className="home-text">
                      <strong>{p.bookTitle}</strong>
                      <small>
                        {placeOf(p.pageId).crumb.split(" › ")[1]} › {p.title}
                      </small>
                    </span>
                  </button>
                );
              })}
            </div>
          </Card>
        )}
        {dueTasks.length > 0 && (
          <Card title="Meine Aufgaben" Icon={ListChecks} more={["Alle anzeigen", () => go("tasks")]}>
            <ul className="home-list">
              {dueTasks.map((t) => {
                const g = groupOf(t);
                return (
                  <li key={`${t.area}|${t.pageId}|${t.line}`} className="home-task">
                    <input type="checkbox" aria-label={`${t.text} erledigt`} onChange={() => tick(t)} />
                    <button type="button" onClick={() => openTask(t)}>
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
        {lastEdits.length > 0 && (
          <Card title="Zuletzt bearbeitet" Icon={Clock} more={["Alle anzeigen", () => go("recent")]}>
            <ul className="home-list">
              {lastEdits.map((e) => {
                const place = placeOf(e.target);
                return (
                  <li key={e.target}>
                    <button type="button" className="home-row" onClick={() => open(place.bookId, e.target)}>
                      <FileText size={18} strokeWidth={1.5} />
                      <span className="home-text">
                        <strong>{place.title}</strong>
                        <small>{place.crumb}</small>
                      </span>
                      <time>{relativeTime(e.at)}</time>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
        {active.length > 0 && (
          <Card title="Aktive Incidents" Icon={TriangleAlert} more={["Alle Incidents", () => go("incidents")]}>
            <ul className="home-list">
              {active.map(({ bookId, incident: i }) => {
                const start = parseStamp(i.start);
                return (
                  <li key={i.pageId}>
                    <button type="button" className={`home-inc prio-${i.priority.toLowerCase()}`} onClick={() => open(bookId, i.pageId)}>
                      <span className="home-inc-no">{i.number}</span>
                      <span className="home-text">
                        <strong>{i.title}</strong>
                        <small>
                          {phaseLabel(i.status)}
                          {start ? ` · seit ${duration(Math.max(0, Date.now() - start.getTime()))}` : ""}
                        </small>
                      </span>
                      <span className="home-prio">{i.priority}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
        {changes.length > 0 && (
          <Card title="Team-Aktivität" Icon={Users}>
            <ul className="home-list">
              {changes.slice(0, 4).map((c) => (
                <li key={`${c.pageId}|${c.at}`}>
                  <button type="button" className="home-row" onClick={() => open(c.bookId, c.pageId)}>
                    <span className="home-initials" aria-hidden="true">
                      {initials(c.user)}
                    </span>
                    <span className="home-text">
                      <strong>
                        {c.user} hat „{c.pageTitle}“ {c.kind === "neu" ? "angelegt" : "geändert"}
                      </strong>
                      <small>{relativeTime(c.at)}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {books.length > 0 && (
          <Card title="Meine Bücher" Icon={BookOpen} more={["Bücherregal öffnen", () => go("shelf")]} wide>
            <div className="home-books">
              {myBooks.map((b) => (
                <button type="button" key={b.id} className="home-book" aria-label={b.title} title={b.title} onClick={() => open(b.id)}>
                  <span className="home-cover">
                    <BookCover book={b} size="large" favorite={b.favorite} />
                  </span>
                  <span>{b.title}</span>
                </button>
              ))}
              <button type="button" className="home-book home-book-new" aria-label="Buch anlegen" onClick={onNewBook}>
                <Plus size={22} />
                <span>Buch anlegen</span>
              </button>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
