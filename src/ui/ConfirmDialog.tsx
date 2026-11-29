import "./dialog.css";

interface Props {
  /** Accessible name of the dialog. */
  label: string;
  message: string;
  confirmLabel: string;
  /** Styles the confirm button as destructive. */
  danger?: boolean;
  onConfirm(): void;
  onCancel(): void;
}

/** Modal yes/no question; Escape or a click outside cancels. */
export function ConfirmDialog({ label, message, confirmLabel, danger, onConfirm, onCancel }: Props) {
  return (
    <div className="dialog-overlay" onClick={onCancel}>
      <div
        className="dialog"
        role="dialog"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
      >
        <p>{message}</p>
        <div className="dialog-actions">
          <button type="button" autoFocus onClick={onCancel}>
            Abbrechen
          </button>
          <button type="button" className={danger ? "danger" : undefined} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
