import { useId, useState } from "react";
import type { SplitOption } from "./split";
import "../ui/dialog.css";
import { useDialogOverlay } from "../ui/useDialogOverlay";

interface Props {
  /** Accessible name and heading of the dialog. */
  label: string;
  /** The question above the choices. */
  message: string;
  options: SplitOption[];
  /** Index of the option chosen at first. */
  initial: number;
  /** Offers keeping the text as one page (an import); without it, cancel is the way out. */
  wholeLabel?: string;
  onWhole?(): void;
  onSplit(option: SplitOption): void;
  onCancel(): void;
}

const PREVIEW = 8;

/** Asks how a long text is cut into pages (or chapters with pages), with a preview of the titles. */
export function SplitDialog({ label, message, options, initial, wholeLabel, onWhole, onSplit, onCancel }: Props) {
  const id = useId();
  const [chosen, setChosen] = useState(Math.max(0, Math.min(initial, options.length - 1)));
  const option = options[chosen];
  const more = option.titles.length - PREVIEW;
  const count =
    option.mode.kind === "chapters"
      ? `${option.chapters} Kapitel, ${option.pages} ${option.pages === 1 ? "Seite" : "Seiten"}`
      : `${option.pages} Seiten`;
  const overlay = useDialogOverlay(onCancel, { isolate: true });
  return (
    <div {...overlay}>
      <div
        className="dialog split-dialog"
        role="dialog"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
      >
        <h2>{label}</h2>
        <p>{message}</p>
        <div className="split-options" role="radiogroup" aria-label="Aufteilen">
          {options.map((o, i) => (
            <label key={i}>
              <input type="radio" name={`${id}-split`} checked={i === chosen} onChange={() => setChosen(i)} />
              <span>
                {o.label}
                <small>{o.mode.kind === "chapters" ? `${o.chapters} Kapitel, ${o.pages} Seiten` : `${o.pages} Seiten`}</small>
              </span>
            </label>
          ))}
        </div>
        <p className="split-preview" aria-label="Vorschau">
          {option.titles.slice(0, PREVIEW).join(" · ")}
          {more > 0 && ` · … und ${more} weitere`}
        </p>
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Abbrechen
          </button>
          {wholeLabel && onWhole && (
            <button type="button" onClick={onWhole}>
              {wholeLabel}
            </button>
          )}
          <button type="button" autoFocus onClick={() => onSplit(option)}>
            Aufteilen ({count})
          </button>
        </div>
      </div>
    </div>
  );
}
