import { useState } from "react";
import { BookOpenText } from "lucide-react";
import type { Runbook } from "../api/types";
import "../ui/dialog.css";
import "./runbook.css";
import { useDialogOverlay } from "../ui/useDialogOverlay";

export type Verdict = "ok" | "fix" | "unused";

interface Props {
  runbooks: Runbook[];
  onDone(verdicts: Record<string, Verdict>): void;
  onSkip(): void;
}

const CHOICES: { id: Verdict; label: string }[] = [
  { id: "ok", label: "Ja, hat funktioniert" },
  { id: "fix", label: "Korrektur nötig" },
  { id: "unused", label: "Nicht benutzt" },
];

/** After an incident: did its runbooks work? */
export function RunbookReview({ runbooks, onDone, onSkip }: Props) {
  const [verdicts, setVerdicts] = useState<Record<string, Verdict>>({});
  const overlay = useDialogOverlay(onSkip);
  return (
    <div {...overlay}>
      <div
        className="dialog"
        role="dialog"
        aria-label="Runbooks prüfen"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onSkip()}
      >
        <h2>Haben die Runbooks funktioniert?</h2>
        <p className="dialog-hint">
          „Ja“ vermerkt im Runbook, dass es heute im Einsatz geprüft wurde. „Korrektur nötig“ legt dir eine Folgeaufgabe an.
        </p>
        <div className="runbook-review">
          {runbooks.map((r) => (
            <div key={r.pageId} className="runbook-review-item" role="group" aria-label={`Runbook ${r.title}`}>
              <strong>
                <BookOpenText size={15} /> {r.title}
              </strong>
              <div className="dialog-actions">
                {CHOICES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={verdicts[r.pageId] === c.id}
                    className={verdicts[r.pageId] === c.id ? "chosen" : undefined}
                    onClick={() => setVerdicts((v) => ({ ...v, [r.pageId]: c.id }))}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="dialog-actions">
          <button type="button" onClick={onSkip}>
            Später
          </button>
          <button type="button" disabled={Object.keys(verdicts).length === 0} onClick={() => onDone(verdicts)}>
            Übernehmen
          </button>
        </div>
      </div>
    </div>
  );
}
