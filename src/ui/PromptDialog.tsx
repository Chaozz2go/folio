import { useState } from "react";
import "./dialog.css";

interface Props {
  heading: string;
  initialValue?: string;
  placeholder?: string;
  submitLabel: string;
  /** A line below the heading (what the value is for). */
  detail?: string;
  /** Allows submitting an empty value (e.g. to remove something). */
  allowEmpty?: boolean;
  onSubmit(value: string): void;
  onCancel(): void;
}

/** Small in-app replacement for `window.prompt`. */
export function PromptDialog({
  heading,
  initialValue = "",
  placeholder,
  submitLabel,
  detail,
  allowEmpty,
  onSubmit,
  onCancel,
}: Props) {
  const [value, setValue] = useState(initialValue);
  const trimmed = value.trim();
  const canSubmit = allowEmpty || trimmed !== "";
  const submit = () => {
    if (canSubmit) onSubmit(trimmed);
  };
  return (
    <div className="dialog-overlay" onClick={onCancel}>
      <div
        className="dialog"
        role="dialog"
        aria-label={heading}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>{heading}</h2>
        {detail && <p className="dialog-detail">{detail}</p>}
        <input
          autoFocus
          placeholder={placeholder}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
            else if (e.key === "Escape") onCancel();
          }}
        />
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="button" disabled={!canSubmit} onClick={submit}>
            {submitLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
