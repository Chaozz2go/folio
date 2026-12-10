import { useEffect, useState } from "react";
import { Archive, AtSign, ListChecks, X } from "lucide-react";
import type { MyMention } from "../api/types";
import { notify } from "./notify";

const TASKS_KEY = "folio.taskReminder";

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function remindedToday(): boolean {
  try {
    return localStorage.getItem(TASKS_KEY) === today();
  } catch {
    return false;
  }
}

function markReminded() {
  try {
    localStorage.setItem(TASKS_KEY, today());
  } catch {
    // only a convenience
  }
}

interface Props {
  /** Tasks due today or late. */
  urgentTasks: number;
  /** What is wrong with the backups, or null. */
  backupProblem: string | null;
  /** Mentions that just appeared (each is told once). */
  newMentions?: MyMention[];
  onShowTasks(): void;
  onShowBackups(): void;
}

/**
 * Small notes in the corner: tasks due today or late (once a day, when Folio starts)
 * and backups that are missing or too old (until they are fine again or closed).
 */
export function Reminders({ urgentTasks, backupProblem, newMentions = [], onShowTasks, onShowBackups }: Props) {
  const [tasksOpen, setTasksOpen] = useState(false);
  const [mentioned, setMentioned] = useState<MyMention[]>([]);
  useEffect(() => {
    if (!newMentions.length) return;
    setMentioned(newMentions);
    const first = newMentions[0];
    void notify(
      newMentions.length > 1
        ? `${newMentions.length} neue Erwähnungen`
        : first.by
          ? `${first.by} hat dich erwähnt`
          : `Erwähnt in „${first.pageTitle}“`,
      newMentions.length > 1 ? "In Folio unter Meine Aufgaben" : first.text,
    );
  }, [newMentions]);
  const [backupClosed, setBackupClosed] = useState<string | null>(null);

  // Once a day; Folio may keep running for days (notification area), so look again now and then.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const every = setInterval(() => setTick((t) => t + 1), 30 * 60_000);
    return () => clearInterval(every);
  }, []);
  useEffect(() => {
    if (urgentTasks > 0 && !remindedToday()) {
      markReminded();
      setTasksOpen(true);
      void notify(
        "Folio: Aufgaben fällig",
        `${urgentTasks === 1 ? "1 Aufgabe ist" : `${urgentTasks} Aufgaben sind`} heute fällig oder überfällig.`,
      );
    }
  }, [urgentTasks, tick]);

  const showBackup = backupProblem !== null && backupClosed !== backupProblem;
  if (!(tasksOpen && urgentTasks > 0) && !showBackup && mentioned.length === 0) return null;
  const first = mentioned[0];
  return (
    <div className="reminders" aria-live="polite">
      {first && (
        <div className="reminder" role="status">
          <AtSign size={18} className="reminder-icon" />
          <div>
            <strong>
              {mentioned.length > 1
                ? `${mentioned.length} neue Erwähnungen`
                : first.by
                  ? `${first.by} hat dich erwähnt`
                  : `Erwähnt in „${first.pageTitle}“`}
            </strong>
            {mentioned.length === 1 && <span className="reminder-detail">{first.text}</span>}
            <button
              type="button"
              className="reminder-go"
              onClick={() => {
                setMentioned([]);
                onShowTasks();
              }}
            >
              Ansehen
            </button>
          </div>
          <button type="button" className="reminder-close" aria-label="Hinweis schließen" onClick={() => setMentioned([])}>
            <X size={15} />
          </button>
        </div>
      )}
      {tasksOpen && urgentTasks > 0 && (
        <div className="reminder" role="status">
          <ListChecks size={18} className="reminder-icon" />
          <div>
            <strong>{urgentTasks === 1 ? "1 Aufgabe ist" : `${urgentTasks} Aufgaben sind`} heute fällig oder überfällig.</strong>
            <button
              type="button"
              className="reminder-go"
              onClick={() => {
                setTasksOpen(false);
                onShowTasks();
              }}
            >
              Aufgaben ansehen
            </button>
          </div>
          <button type="button" className="reminder-close" aria-label="Erinnerung schließen" onClick={() => setTasksOpen(false)}>
            <X size={15} />
          </button>
        </div>
      )}
      {showBackup && (
        <div className="reminder warn" role="alert">
          <Archive size={18} className="reminder-icon" />
          <div>
            <strong>Backup prüfen</strong>
            <span>{backupProblem}</span>
            <button
              type="button"
              className="reminder-go"
              onClick={() => {
                setBackupClosed(backupProblem);
                onShowBackups();
              }}
            >
              Zu den Backups
            </button>
          </div>
          <button type="button" className="reminder-close" aria-label="Hinweis schließen" onClick={() => setBackupClosed(backupProblem)}>
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
