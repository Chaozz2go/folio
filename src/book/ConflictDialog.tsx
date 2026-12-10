import "../ui/dialog.css";
import { useDialogOverlay } from "../ui/useDialogOverlay";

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

/** Marks the open conflict in the DOM so app-wide navigation (search palette) can wait for it. */
export const CONFLICT_MARKER = "data-page-conflict";

/** true while a ConflictDialog is shown anywhere in the app. */
export const conflictOpen = () => document.querySelector(`[${CONFLICT_MARKER}]`) !== null;

/** Modal choice when the open page changed on disk while it has unsaved edits. */
export function ConflictDialog({ onKeepMine, onLoadOther }: Props) {
  const overlay = useDialogOverlay();
  return (
    <div {...overlay} {...{ [CONFLICT_MARKER]: "" }}>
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
