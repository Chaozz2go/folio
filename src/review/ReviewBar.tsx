import { CalendarCheck, CalendarClock, Check, Pencil } from "lucide-react";
import { readFields } from "../incident/incident";
import { showDate } from "../runbook/runbook";
import { DUE, EVERY, dueText, monthsOf, reviewState, rhythmText } from "./review";
import "./review.css";

interface Props {
  frontMatter: string;
  /** Someone else edits the page, or no write access: only look. */
  readOnly?: boolean;
  onChecked(): void;
  onEdit(): void;
}

/** Above a page with a Prüfdatum: until when it should be checked, by whom, and "Geprüft". */
export function ReviewBar({ frontMatter, readOnly = false, onChecked, onEdit }: Props) {
  const f = readFields(frontMatter);
  const due = f[DUE];
  if (!due || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return null;
  const state = reviewState(due);
  const Icon = state === "ok" ? CalendarCheck : CalendarClock;
  return (
    <div className={`review-bar review-${state}`} contentEditable={false} role="status">
      <Icon size={16} aria-hidden />
      <span className="review-main">
        {state === "ok" ? (
          <>Prüfen bis {showDate(due)}</>
        ) : (
          <strong>
            Prüfung {dueText(due)} ({showDate(due)})
          </strong>
        )}
        <small>
          {rhythmText(monthsOf(f[EVERY]))}
          {f.verantwortlich && ` · ${f.verantwortlich}`}
          {f.zuletzt_geprueft && ` · zuletzt geprüft ${showDate(f.zuletzt_geprueft)}${f.geprueft_von ? ` von ${f.geprueft_von}` : ""}`}
        </small>
      </span>
      {!readOnly && (
        <span className="review-actions">
          <button type="button" className="review-edit" title="Rhythmus oder Verantwortliche ändern" onClick={onEdit}>
            <Pencil size={13} /> Ändern
          </button>
          <button
            type="button"
            className={state === "ok" ? "review-check" : "review-check btn-primary"}
            title="Die Seite stimmt noch: das nächste Prüfdatum rückt einen Rhythmus weiter"
            onClick={onChecked}
          >
            <Check size={14} /> Geprüft
          </button>
        </span>
      )}
    </div>
  );
}
