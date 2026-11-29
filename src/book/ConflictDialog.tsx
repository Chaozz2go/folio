import "../ui/dialog.css";

/** Thrown by a flush while the conflict dialog waits for the user: nothing was written. */
export class UnresolvedConflictError extends Error {
  constructor() {
    super("Bitte zuerst entscheiden, welche Fassung der Seite gelten soll.");
    this.name = "UnresolvedConflictError";
  }
}

interface Props {
  onKeepMine(): void;
  onLoadOther(): void;
}

/** Modal choice when the open page changed on disk while it has unsaved edits. */
export function ConflictDialog({ onKeepMine, onLoadOther }: Props) {
  return (
    <div className="dialog-overlay">
      <div className="dialog" role="dialog" aria-label="Seite geändert">
        <p>Diese Seite wurde außerhalb der App geändert.</p>
        <div className="dialog-actions">
          <button type="button" autoFocus onClick={onKeepMine}>
            Meine Fassung behalten
          </button>
          <button type="button" onClick={onLoadOther}>
            Andere Fassung laden
          </button>
        </div>
      </div>
    </div>
  );
}
