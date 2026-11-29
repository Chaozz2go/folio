import { useState } from "react";

interface Props {
  bookTitle: string;
  /** The shelf the book stands on now (null = unsorted). */
  current: string | null;
  /** All existing shelves, sorted. */
  regale: string[];
  onPick(regal: string | null): void;
  onCancel(): void;
}

/** Puts a book on an existing shelf, a new one, or none. */
export function RegalDialog({ bookTitle, current, regale, onPick, onCancel }: Props) {
  const [name, setName] = useState("");
  const trimmed = name.trim();
  const create = () => {
    if (trimmed) onPick(trimmed);
  };
  const choice = (selected: boolean) => (selected ? "regal-choice current" : "regal-choice");
  return (
    <div className="shelf-overlay" onClick={onCancel}>
      <div
        className="shelf-dialog"
        role="dialog"
        aria-label="In Regal stellen"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel();
        }}
      >
        <h2>{`„${bookTitle}“ in Regal stellen`}</h2>
        <div className="regal-choices">
          {regale.map((r) => (
            <button
              key={r}
              type="button"
              className={choice(r === current)}
              aria-pressed={r === current}
              onClick={() => onPick(r)}
            >
              {r}
            </button>
          ))}
          <button
            type="button"
            className={choice(current === null)}
            aria-pressed={current === null}
            onClick={() => onPick(null)}
          >
            Kein Regal
          </button>
        </div>
        <div className="regal-new">
          <input
            autoFocus
            placeholder="Neues Regal"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") create();
            }}
          />
          <button type="button" disabled={!trimmed} onClick={create}>
            Hineinstellen
          </button>
        </div>
        <div className="shelf-dialog-actions">
          <button type="button" onClick={onCancel}>
            Abbrechen
          </button>
        </div>
      </div>
    </div>
  );
}
