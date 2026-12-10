import "./dialog.css";
import { useDialogOverlay } from "./useDialogOverlay";

interface Props {
  /** Accessible name of the dialog. */
  label: string;
  message: string;
  /** Optional secondary text, e.g. an error message. */
  detail?: string;
  confirmLabel: string;
  /** Styles the confirm button as destructive. */
  danger?: boolean;
  onConfirm(): void;
  onCancel(): void;
  /** A second way to go on (shown between cancel and confirm). */
  alternativeLabel?: string;
  onAlternative?(): void;
}

/** Modal yes/no question; Escape or a click outside cancels. */
export function ConfirmDialog({
  label,
  message,
  detail,
  confirmLabel,
  danger,
  onConfirm,
  onCancel,
  alternativeLabel,
  onAlternative,
}: Props) {
  const overlay = useDialogOverlay(onCancel, { isolate: true });
  return (
    // A question inside another dialog: a click beside it answers only the question.
    <div {...overlay}>
      <div
        className="dialog"
        role="dialog"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
      >
        <p>{message}</p>
        {detail && <p className="dialog-detail">{detail}</p>}
        <div className="dialog-actions">
          <button type="button" autoFocus onClick={onCancel}>
            Abbrechen
          </button>
          {alternativeLabel && onAlternative && (
            <button type="button" onClick={onAlternative}>
              {alternativeLabel}
            </button>
          )}
          <button type="button" className={danger ? "danger" : undefined} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
