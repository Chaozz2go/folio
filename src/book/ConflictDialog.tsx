import "../ui/dialog.css";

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
