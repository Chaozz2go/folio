import { requestComment } from "../comments/openComment";
import { requestJump } from "../search/jump";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AtSign, CalendarClock, Check, ChevronDown, ChevronRight, ListChecks, Plus, Repeat, Users, X } from "lucide-react";
import {
  addTask,
  completeTask,
  doneTasks,
  finishMention,
  forgetDone,
  markReviewed,
  myMentions,
  myTasks,
  readPage,
  reopenDone,
  reviewPages,
  teamMembers,
} from "../api/shelf";
import { TaskDialog } from "../tasks/TaskDialog";
import { rhythmOf } from "../tasks/taskLine";
import type { DoneTask, MyMention, MyTask, ReviewPage } from "../api/types";
import { REVIEWS_CHANGED, dueText, myReviews, reviewState } from "../review/review";
import { showDate } from "../runbook/runbook";
import { markSeen, mentionKey, unseen } from "../ui/mentions";
import { useApp, useShelfChanged } from "../state/AppState";
import { LibraryHeader } from "./LibraryPages";
import "../review/review.css";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** "15.12.2026" → Date (start of day). */
export function parseDue(s: string): Date | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s);
  return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
}

const WEEKDAY = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
const MONTH = ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez."];

/**
 * The due date as people say it: "Heute", "Morgen", "Gestern", the weekday within the
 * coming week, else "3. Dez." (with the year when it is another year).
 */
export function friendlyDue(s: string, today = new Date()): string {
  const due = parseDue(s);
  if (!due) return s;
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((due.getTime() - start.getTime()) / 86_400_000);
  if (days === 0) return "Heute";
  if (days === 1) return "Morgen";
  if (days === -1) return "Gestern";
  if (days > 1 && days < 7) return WEEKDAY[due.getDay()];
  const day = `${due.getDate()}. ${MONTH[due.getMonth()]}`;
  return due.getFullYear() === today.getFullYear() ? day : `${day} ${due.getFullYear()}`;
}

type Group = "late" | "today" | "week" | "later" | "none";
const GROUPS: { id: Group; title: string }[] = [
  { id: "late", title: "Überfällig" },
  { id: "today", title: "Heute" },
  { id: "week", title: "Nächste 7 Tage" },
  { id: "later", title: "Später" },
  { id: "none", title: "Ohne Datum" },
];

export function groupOf(task: MyTask, today = new Date()): Group {
  const due = parseDue(task.due);
  if (!due) return "none";
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((due.getTime() - start.getTime()) / 86_400_000);
  if (days < 0) return "late";
  if (days === 0) return "today";
  if (days <= 7) return "week";
  return "later";
}

/** Tells the navigation that the tasks changed (its counter). */
export const TASKS_CHANGED = "folio:tasks-changed";

/** All open tasks that name the user, from the own books and the team's. */
export function TasksPage({ onError }: { onError(message: string): void }) {
  const { openBook, team, switchArea, requestLeave } = useApp();
  const [tasks, setTasks] = useState<MyTask[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [mentions, setMentions] = useState<MyMention[]>([]);
  /** What was ticked off (newest first), folded away until wanted. */
  const [done, setDone] = useState<DoneTask[]>([]);
  const [showDone, setShowDone] = useState(false);
  const [creating, setCreating] = useState(false);
  const [people, setPeople] = useState<string[]>([]);
  useEffect(() => {
    if (!creating) return;
    void Promise.resolve()
      .then(() => teamMembers())
      .then((list) => setPeople(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, [creating]);
  /** Pages the user is to look over again: due ones first, later ones with their date. */
  const [reviews, setReviews] = useState<ReviewPage[]>([]);
  const load = useCallback(() => {
    myTasks().then(setTasks, (e) => onError(errText(e)));
    Promise.resolve()
      .then(reviewPages)
      .then(
        (list) => setReviews(myReviews(Array.isArray(list) ? list : [])),
        () => setReviews([]),
      );
    Promise.resolve()
      .then(myMentions)
      .then(
        (list) => setMentions(unseen(list ?? [])),
        () => setMentions([]),
      );
    Promise.resolve()
      .then(doneTasks)
      .then(
        (list) => setDone(Array.isArray(list) ? list : []),
        () => setDone([]),
      );
  }, [onError]);
  const seen = (...list: MyMention[]) => {
    markSeen(...list);
    const gone = new Set(list.map(mentionKey));
    setMentions((old) => old.filter((x) => !gone.has(mentionKey(x))));
  };
  useEffect(load, [load]);
  useShelfChanged(() => load());
  useEffect(() => {
    window.addEventListener(REVIEWS_CHANGED, load);
    return () => window.removeEventListener(REVIEWS_CHANGED, load);
  }, [load]);

  const reviewKey = (r: ReviewPage) => `${r.area}:${r.pageId}`;
  /** The page still holds: its next Prüfdatum moves on. */
  const checked = async (r: ReviewPage) => {
    setBusy(reviewKey(r));
    try {
      await markReviewed(r.area, r.pageId);
      setReviews((old) => old.filter((x) => reviewKey(x) !== reviewKey(r)));
      window.dispatchEvent(new Event(REVIEWS_CHANGED));
    } catch (e) {
      onError(`Nicht als geprüft vermerkt: ${errText(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const grouped = useMemo(() => {
    const map = new Map<Group, MyTask[]>();
    for (const t of tasks ?? []) {
      const g = groupOf(t);
      map.set(g, [...(map.get(g) ?? []), t]);
    }
    for (const list of map.values())
      list.sort((a, b) => (parseDue(a.due)?.getTime() ?? 0) - (parseDue(b.due)?.getTime() ?? 0) || a.bookTitle.localeCompare(b.bookTitle));
    return map;
  }, [tasks]);

  const key = (t: MyTask) => `${t.area}:${t.pageId}:${t.line}`;

  /** Ticked off by mistake: back into its page (and into the list above). */
  const reopening = useRef(false);
  const reopen = async (d: DoneTask) => {
    // A double click must not put the line in twice.
    if (reopening.current) return;
    reopening.current = true;
    try {
      await reopenDone(d.area, d.id);
      load();
      window.dispatchEvent(new CustomEvent(TASKS_CHANGED));
    } catch (e) {
      onError(`Nicht wieder geöffnet: ${errText(e)}`);
    } finally {
      reopening.current = false;
    }
  };
  const forget = async (d: DoneTask | null) => {
    try {
      await forgetDone(d?.area ?? null, d?.id ?? null);
      setDone((old) => (d ? old.filter((x) => !(x.id === d.id && x.area === d.area)) : []));
    } catch (e) {
      onError(errText(e));
    }
  };

  const tick = async (t: MyTask) => {
    setBusy(key(t));
    try {
      await completeTask(t);
      setTasks((old) => (old ?? []).filter((x) => key(x) !== key(t)));
      void Promise.resolve()
        .then(doneTasks)
        .then(
          (list) => setDone(Array.isArray(list) ? list : []),
          () => {},
        );
      window.dispatchEvent(new CustomEvent(TASKS_CHANGED));
    } catch (e) {
      onError(`Aufgabe nicht abgehakt: ${errText(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const create = async (line: string, area: MyTask["area"]) => {
    setCreating(false);
    try {
      await addTask(area, line);
      load();
      window.dispatchEvent(new CustomEvent(TASKS_CHANGED));
    } catch (e) {
      onError(`Aufgabe nicht angelegt: ${errText(e)}`);
    }
  };

  /** A line that mentions the user is done: it leaves the page. */
  const finish = async (m: MyMention) => {
    try {
      await finishMention(m);
      setMentions((old) => old.filter((x) => !(mentionKey(x) === mentionKey(m) && x.line === m.line)));
      window.dispatchEvent(new CustomEvent(TASKS_CHANGED));
    } catch (e) {
      onError(`Nicht erledigt: ${errText(e)}`);
    }
  };

  /** Opens the page right at the task's (or mention's) line. */
  const open = (t: { area: MyTask["area"]; bookId: string; pageId: string; text?: string; comment?: string | null; line?: number }) =>
    requestLeave(() => {
      const here = team?.area ?? "privat";
      const go = () => {
        if (t.comment) requestComment(t.pageId, t.comment);
        openBook(t.bookId, t.pageId);
        const text = t.text;
        if (!text || t.comment) return;
        // The same text more than once on the page: which of them (by the lines above).
        void Promise.resolve()
          .then(() => (typeof t.line === "number" && t.line > 0 ? readPage(t.pageId) : ""))
          .then(
            (md) => {
              const lines = (md ?? "").split(/\r?\n/).slice(0, t.line ?? 0);
              requestJump(t.pageId, text, lines.filter((l) => l.includes(text)).length);
            },
            () => requestJump(t.pageId, text, 0),
          );
      };
      if (t.area !== here && switchArea) {
        switchArea(t.area).then(go, (e) => onError(errText(e)));
      } else go();
    });

  return (
    <div className="lib-page">
      <LibraryHeader
        icon={<ListChecks size={30} strokeWidth={1.4} />}
        title="Meine Aufgaben"
        subtitle="Erwähnungen, Aufgaben für dich (@Name), Aufgaben mit Datum aus deinen eigenen Büchern und Seiten, die geprüft werden sollten."
        action={
          <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
            <Plus size={16} /> Neue Aufgabe
          </button>
        }
      />
      {creating && (
        <TaskDialog
          me={team?.userName ?? ""}
          people={people}
          withTeam={!!team?.teamPath && team.teamReachable}
          area={team?.area === "team" ? "team" : "privat"}
          onSubmit={(line, area) => void create(line, area)}
          onCancel={() => setCreating(false)}
        />
      )}
      {mentions.length > 0 && (
        <section className="task-group task-mentions" aria-label="Erwähnungen">
          <h2>
            Erwähnungen <small>{mentions.length}</small>
            {mentions.length > 1 && (
              <button type="button" className="task-seen task-seen-all" onClick={() => seen(...mentions)}>
                Alle gesehen
              </button>
            )}
          </h2>
          <ul>
            {mentions.map((m) => (
              <li key={`${mentionKey(m)}|${m.line}`}>
                {m.removable ? (
                  <input
                    type="checkbox"
                    aria-label={`„${m.text}“ erledigt`}
                    title="Erledigt: die Zeile verschwindet aus dem Buch"
                    onChange={() => void finish(m)}
                  />
                ) : (
                  <AtSign size={15} className="task-mention-icon" aria-hidden="true" />
                )}
                <button type="button" className="task-text" onClick={() => open(m)} title="Seite öffnen">
                  <span>{m.text}</span>
                  <small>
                    {m.area === "team" && (
                      <span className="task-team">
                        <Users size={12} /> Team
                      </span>
                    )}
                    {m.bookTitle} · {m.pageTitle}
                    {m.comment && ` · Kommentar von ${m.by}`}
                  </small>
                </button>
                <button type="button" className="task-seen" onClick={() => seen(m)}>
                  Gesehen
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {reviews.length > 0 && (
        <section className="task-group task-reviews" aria-label="Seiten prüfen">
          <h2>
            Seiten prüfen <small>{reviews.length}</small>
          </h2>
          <ul>
            {reviews.map((r) => (
              <li key={reviewKey(r)}>
                <CalendarClock size={15} className="task-mention-icon" aria-hidden="true" />
                <button type="button" className="task-text" onClick={() => open(r)} title="Seite öffnen">
                  <span>{r.pageTitle}</span>
                  <small>
                    {r.area === "team" && (
                      <span className="task-team">
                        <Users size={12} /> Team
                      </span>
                    )}
                    {r.bookTitle}
                    {r.checked && ` · zuletzt geprüft ${showDate(r.checked)}`}
                  </small>
                </button>
                {reviewState(r.due) === "ok" ? (
                  <span className="task-review-due planned" title={dueText(r.due)}>
                    fällig am {showDate(r.due)}
                  </span>
                ) : (
                  <>
                    <span className={`task-review-due${reviewState(r.due) === "late" ? " late" : ""}`} title={showDate(r.due)}>
                      {dueText(r.due)}
                    </span>
                    <button
                      type="button"
                      className="task-seen"
                      disabled={busy === reviewKey(r)}
                      title="Die Seite stimmt noch: das nächste Prüfdatum rückt einen Rhythmus weiter"
                      onClick={() => void checked(r)}
                    >
                      Geprüft
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {tasks !== null && tasks.length === 0 && (
        <p className="lib-empty">
          Nichts offen. Eine Aufgabe erscheint hier, wenn sie dich nennt, z. B.{" "}
          <code>- [ ] Router tauschen — {team?.userName ?? "Name"} bis 15.12.2026</code>.
        </p>
      )}
      {GROUPS.filter((g) => grouped.get(g.id)?.length).map((g) => (
        <section key={g.id} className={`task-group task-${g.id}`} aria-label={g.title}>
          <h2>
            {g.title} <small>{grouped.get(g.id)!.length}</small>
          </h2>
          <ul>
            {grouped.get(g.id)!.map((t) => (
              <li key={key(t)}>
                <input type="checkbox" aria-label={`„${t.text}“ erledigt`} disabled={busy === key(t)} onChange={() => void tick(t)} />
                <button type="button" className="task-text" onClick={() => open(t)} title="Seite öffnen">
                  <span>{t.text}</span>
                  <small>
                    {t.area === "team" && (
                      <span className="task-team">
                        <Users size={12} /> Team
                      </span>
                    )}
                    {t.bookTitle} · {t.pageTitle}
                  </small>
                </button>
                {rhythmOf(t.text) && (
                  <span className="task-repeat" title={`Kommt nach dem Abhaken wieder: ${rhythmOf(t.text)}`}>
                    <Repeat size={13} aria-hidden /> {rhythmOf(t.text)}
                  </span>
                )}
                {t.due && (
                  <span className="task-due" title={t.due}>
                    {friendlyDue(t.due)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {done.length > 0 && (
        <section className="task-group task-done" aria-label="Erledigt">
          <h2>
            <button type="button" className="task-done-toggle" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
              {showDone ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              Erledigt ({done.length})
            </button>
            {showDone && (
              <button type="button" className="task-seen task-seen-all" onClick={() => void forget(null)}>
                Liste leeren
              </button>
            )}
          </h2>
          {showDone && (
            <ul aria-label="Erledigt">
              {done.map((d) => (
                <li key={`${d.area}:${d.id}`}>
                  <Check size={15} className="task-done-check" aria-hidden />
                  <button
                    type="button"
                    className="task-text"
                    onClick={() => open({ area: d.area, bookId: d.bookId, pageId: d.pageId })}
                    title="Seite öffnen"
                  >
                    <s className="task-done-text">{d.text}</s>
                    <small>
                      {d.area === "team" && (
                        <span className="task-team">
                          <Users size={12} /> Team
                        </span>
                      )}
                      {d.bookTitle} · {d.pageTitle} · erledigt {doneAt(d.done)}
                    </small>
                  </button>
                  {!d.recurring && (
                    <button type="button" className="task-seen" onClick={() => void reopen(d)}>
                      Wieder öffnen
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`„${d.text}“ aus der Liste nehmen`}
                    title="Aus meiner Erledigt-Liste nehmen (die Seite bleibt, wie sie ist)"
                    onClick={() => void forget(d)}
                  >
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

/** "05.12. 14:20" */
function doneAt(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}. ${p(d.getHours())}:${p(d.getMinutes())}`;
}
