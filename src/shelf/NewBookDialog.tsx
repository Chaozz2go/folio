import { useState } from "react";

export type NewBookKind = "book" | "incident";

interface Props {
  heading: string;
  initialValue?: string;
  submitLabel: string;
  /** Offers a choice between a normal book and an incident book. */
  offerKinds?: boolean;
  onSubmit(title: string, kind: NewBookKind): void;
  onCancel(): void;
}

export function NewBookDialog({ heading, initialValue = "", submitLabel, offerKinds = false, onSubmit, onCancel }: Props) {
  const [title, setTitle] = useState(initialValue);
  const [kind, setKind] = useState<NewBookKind>("book");
  const trimmed = title.trim();
  const submit = () => {
    if (trimmed) onSubmit(trimmed, kind);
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
        {offerKinds && (
          <div className="book-kinds" role="radiogroup" aria-label="Art des Buchs">
            {(
              [
                ["book", "Buch", "Kapitel und Seiten, frei gestaltet"],
                ["incident", "Incident-Buch", "Störungen mit Nummer, Status, Priorität und Zeitlinie"],
              ] as const
            ).map(([id, label, hint]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={kind === id}
                className={kind === id ? "active" : ""}
                onClick={() => {
                  setKind(id);
                  if (id === "incident" && !title.trim()) setTitle("Incidents");
                }}
              >
                <b>{label}</b>
                <small>{hint}</small>
              </button>
            ))}
          </div>
        )}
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
