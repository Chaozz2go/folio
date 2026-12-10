import { useState } from "react";
import { useDialogOverlay } from "../ui/useDialogOverlay";

interface Props {
  date: string;
  name: string;
  /** The PDF has a stamp already (else it is set now). */
  existing: boolean;
  busy: boolean;
  onSave(date: string, name: string): void;
  /** Choose another place on the page (date and name are kept). */
  onMove(date: string, name: string): void;
  onRemove(): void;
  onCancel(): void;
}

/** Date and name of an Eingangsstempel; for one that is there: move or take off. */
export function StampDialog({ date: d0, name: n0, existing, busy, onSave, onMove, onRemove, onCancel }: Props) {
  const [date, setDate] = useState(d0);
  const [name, setName] = useState(n0);
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const overlay = useDialogOverlay(onCancel);
  return (
    <div {...overlay}>
      <form
        className="dialog stamp-dialog"
        role="dialog"
        aria-label="Eingangsstempel"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
        onSubmit={(e) => {
          e.preventDefault();
          if (ok && !busy) onSave(date, name);
        }}
      >
        <h2>Eingangsstempel</h2>
        <p className="dialog-hint">
          Der Stempel wird fest in die PDF geschrieben und ist auch beim Drucken und ohne Folio zu sehen. Folio hebt die Datei ohne Stempel
          auf, so lässt er sich jederzeit ändern oder entfernen.
        </p>
        <label className="stamp-field">
          <span>Eingegangen am</span>
          <input type="date" value={date} autoFocus onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="stamp-field">
          <span>Name</span>
          <input type="text" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="dialog-actions">
          {existing && (
            <>
              <button type="button" className="danger" disabled={busy} onClick={onRemove}>
                Entfernen
              </button>
              <button type="button" disabled={busy || !ok} onClick={() => onMove(date, name)}>
                Woanders hinsetzen
              </button>
            </>
          )}
          <button type="button" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="submit" className="primary" disabled={busy || !ok}>
            {existing ? "Speichern" : "Stempeln"}
          </button>
        </div>
      </form>
    </div>
  );
}
