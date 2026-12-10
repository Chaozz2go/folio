import { useId, useState } from "react";
import { Repeat } from "lucide-react";
import type { Area } from "../api/types";
import { REPEATS, taskLine } from "./taskLine";
import "../ui/dialog.css";
import "./taskDialog.css";
import { useDialogOverlay } from "../ui/useDialogOverlay";

interface Props {
  /** The user: tasks are for them unless someone else is chosen. */
  me: string;
  /** Names to choose from (team members). */
  people: string[];
  /** Offer Privat or Team (only with a reachable team folder). */
  withTeam?: boolean;
  /** Where the task goes at first. */
  area?: Area;
  heading?: string;
  submitLabel?: string;
  /** For whom at first (else the user). */
  who?: string;
  /** The task's text at first. */
  text?: string;
  /** The button that closes without a task. */
  cancelLabel?: string;
  onSubmit(line: string, area: Area): void;
  onCancel(): void;
}

/**
 * "Neue Aufgabe": text, for whom, due date and rhythm, without knowing how to write it.
 * Shows the line as it will stand in the book.
 */
export function TaskDialog({
  me,
  people,
  withTeam,
  area: start = "privat",
  heading = "Neue Aufgabe",
  submitLabel = "Aufgabe anlegen",
  who: firstWho,
  text: firstText = "",
  cancelLabel = "Abbrechen",
  onSubmit,
  onCancel,
}: Props) {
  const [text, setText] = useState(firstText);
  const [who, setWho] = useState(firstWho ?? me);
  const [due, setDue] = useState("");
  const [repeat, setRepeat] = useState("");
  const [area, setArea] = useState<Area>(start);
  const id = useId();
  const line = taskLine({ text, who, due, repeat });
  const ok = text.trim() !== "";
  const submit = () => ok && onSubmit(line, withTeam ? area : "privat");
  const names = [...new Set([me, ...people].filter(Boolean))];

  const overlay = useDialogOverlay(onCancel);
  return (
    <div {...overlay}>
      <div
        className="dialog task-dialog"
        role="dialog"
        aria-label={heading}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel();
        }}
      >
        <h2>{heading}</h2>
        <label className="task-field">
          <span>Aufgabe</span>
          <input
            autoFocus
            aria-label="Aufgabe"
            placeholder="z. B. Backup-Band wechseln"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
            }}
          />
        </label>
        <div className="task-row">
          <label className="task-field">
            <span>Für</span>
            <input
              aria-label="Für"
              list={`${id}-people`}
              value={who}
              onChange={(e) => setWho(e.target.value)}
              placeholder="niemand bestimmtes"
            />
            <datalist id={`${id}-people`}>
              {names.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </label>
          <label className="task-field">
            <span>Fällig am</span>
            <input aria-label="Fällig am" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
          <label className="task-field">
            <span>Wiederholen</span>
            <select aria-label="Wiederholen" value={repeat} onChange={(e) => setRepeat(e.target.value)}>
              {REPEATS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {withTeam && (
          <div className="task-area" role="radiogroup" aria-label="Bereich">
            {(["privat", "team"] as const).map((a) => (
              <label key={a}>
                <input type="radio" name={`${id}-area`} checked={area === a} onChange={() => setArea(a)} />
                {a === "privat" ? "Privat" : "Team"}
              </label>
            ))}
          </div>
        )}
        <div className="task-preview">
          <span>So steht sie im Buch:</span>
          <code>{`- [ ] ${ok ? line : "…"}`}</code>
          {repeat && (
            <p>
              <Repeat size={13} aria-hidden /> Kommt nach dem Abhaken mit dem nächsten Termin wieder
              {due ? "." : " (ohne Datum ab heute)."}
            </p>
          )}
          {who.trim() && <p>Abgehakt verschwindet die Zeile aus dem Buch.</p>}
        </div>
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="button" disabled={!ok} onClick={submit}>
            {submitLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
