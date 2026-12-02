import { useEffect, useState } from "react";
import { Archive, ListChecks, X } from "lucide-react";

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
  onShowTasks(): void;
  onShowBackups(): void;
}

/**
 * Small notes in the corner: tasks due today or late (once a day, when Folio starts)
 * and backups that are missing or too old (until they are fine again or closed).
 */
export function Reminders({ urgentTasks, backupProblem, onShowTasks, onShowBackups }: Props) {
  const [tasksOpen, setTasksOpen] = useState(false);
  const [backupClosed, setBackupClosed] = useState<string | null>(null);

  useEffect(() => {
    if (urgentTasks > 0 && !remindedToday()) {
      markReminded();
      setTasksOpen(true);
    }
  }, [urgentTasks]);

  const showBackup = backupProblem !== null && backupClosed !== backupProblem;
  if (!(tasksOpen && urgentTasks > 0) && !showBackup) return null;
  return (
    <div className="reminders" aria-live="polite">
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
