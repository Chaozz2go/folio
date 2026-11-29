import { useState } from "react";

interface Props {
  heading: string;
  initialValue?: string;
  submitLabel: string;
  onSubmit(title: string): void;
  onCancel(): void;
}

export function NewBookDialog({ heading, initialValue = "", submitLabel, onSubmit, onCancel }: Props) {
  const [title, setTitle] = useState(initialValue);
  const trimmed = title.trim();
  const submit = () => {
    if (trimmed) onSubmit(trimmed);
  };
  return (
    <div className="shelf-overlay" onClick={onCancel}>
      <div
        className="shelf-dialog"
        role="dialog"
        aria-label={heading}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>{heading}</h2>
        <input
          autoFocus
          placeholder="Titel"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
            else if (e.key === "Escape") onCancel();
          }}
        />
        <div className="shelf-dialog-actions">
          <button type="button" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="button" disabled={!trimmed} onClick={submit}>
            {submitLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
