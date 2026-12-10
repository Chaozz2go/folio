import { useEffect, useState } from "react";
import { readPage } from "../api/shelf";
import { readFields } from "../incident/incident";
import { splitFrontMatter } from "../editor/markdown";
import { useDialogOverlay } from "../ui/useDialogOverlay";
import { DUE, EVERY, RHYTHMS, monthsOf, rhythmText } from "./review";
import "../ui/dialog.css";
import "./review.css";

interface Props {
  pageId: string;
  pageTitle: string;
  /** Names to suggest as the one responsible. */
  people: string[];
  onSubmit(months: number | null, owner: string): void;
  onCancel(): void;
}

/** Sets how often a page should be checked, and who looks after it. */
export function ReviewDialog({ pageId, pageTitle, people, onSubmit, onCancel }: Props) {
  const [months, setMonths] = useState(12);
  const [owner, setOwner] = useState("");
  const [had, setHad] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => readPage(pageId))
      .then(
        (md) => {
          if (!live) return;
          const f = readFields(splitFrontMatter((md ?? "").replace(/\r\n/g, "\n")).frontMatter);
          setHad(!!f[DUE]);
          if (f[DUE] || f[EVERY]) setMonths(monthsOf(f[EVERY]));
          setOwner(f.verantwortlich ?? "");
          setLoaded(true);
        },
        () => live && setLoaded(true),
      );
    return () => {
      live = false;
    };
  }, [pageId]);
  const overlay = useDialogOverlay(onCancel);
  const options = RHYTHMS.includes(months) ? RHYTHMS : [...RHYTHMS, months].sort((a, b) => a - b);
  return (
    <div {...overlay}>
      <div className="dialog review-dialog" role="dialog" aria-label="Prüfdatum festlegen" onClick={(e) => e.stopPropagation()}>
        <h2>Prüfdatum für „{pageTitle}“</h2>
        <p className="review-dialog-hint">
          Folio erinnert in „Meine Aufgaben“ und in der Glocke, wenn die Seite wieder durchgesehen werden sollte.
        </p>
        <label className="review-dialog-field">
          <span>Prüfen</span>
          <select value={months} disabled={!loaded} onChange={(e) => setMonths(Number(e.target.value))}>
            {options.map((m) => (
              <option key={m} value={m}>
                {rhythmText(m)}
              </option>
            ))}
          </select>
        </label>
        <label className="review-dialog-field">
          <span>Verantwortlich</span>
          <input
            list="review-people"
            value={owner}
            disabled={!loaded}
            placeholder="niemand bestimmtes"
            onChange={(e) => setOwner(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && loaded && onSubmit(months, owner.trim())}
          />
          <datalist id="review-people">
            {people.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </label>
        <div className="dialog-actions">
          {had && (
            <button type="button" className="danger review-remove" onClick={() => onSubmit(null, owner.trim())}>
              Kein Prüfdatum
            </button>
          )}
          <button type="button" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="button" disabled={!loaded} onClick={() => onSubmit(months, owner.trim())}>
            Speichern
          </button>
        </div>
      </div>
    </div>
  );
}
