import { useState } from "react";
import { REPEATS, taskLine } from "../tasks/taskLine";
import { useDialogOverlay } from "../ui/useDialogOverlay";
import "../ui/dialog.css";
import "./logbook.css";

interface Props {
  server: string;
  /** Names to suggest for who does it. */
  people: string[];
  /** The task's line, e.g. "Windows-Updates einspielen @Chris monatlich bis 15.01.2027". */
  onSubmit(line: string): void;
  onCancel(): void;
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Plans a recurring maintenance for a server: what, how often, when next, by whom. */
export function MaintenanceDialog({ server, people, onSubmit, onCancel }: Props) {
  const [text, setText] = useState("");
  const [repeat, setRepeat] = useState("monatlich");
  const [due, setDue] = useState(() => iso(new Date()));
  const [who, setWho] = useState("");
  const overlay = useDialogOverlay(onCancel);
  const ok = text.trim().length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(due);
  const submit = () => ok && onSubmit(taskLine({ text, who, due, repeat }));
  return (
    <div {...overlay}>
      <div className="dialog maintenance-dialog" role="dialog" aria-label="Wartung planen" onClick={(e) => e.stopPropagation()}>
        <h2>Wartung für {server} planen</h2>
        <p className="maintenance-hint">
          Steht unter „Wartung“ auf der Seite des Servers und in „Meine Aufgaben“. Abgehakt kommt sie mit dem nächsten Termin wieder, und
          das Logbuch bekommt einen Eintrag.
        </p>
        <label className="maintenance-field">
          <span>Aufgabe</span>
          <input
            autoFocus
            value={text}
            placeholder="z. B. Windows-Updates einspielen"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
          />
        </label>
        <label className="maintenance-field">
          <span>Wie oft</span>
          <select value={repeat} onChange={(e) => setRepeat(e.target.value)}>
            {REPEATS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label className="maintenance-field">
          <span>Nächstes Mal</span>
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
        <label className="maintenance-field">
          <span>Wer</span>
          <input
            list="maintenance-people"
            value={who}
            placeholder="niemand bestimmtes"
            onChange={(e) => setWho(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
          />
          <datalist id="maintenance-people">
            {people.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </label>
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="button" disabled={!ok} onClick={submit}>
            Planen
          </button>
        </div>
      </div>
    </div>
  );
}
