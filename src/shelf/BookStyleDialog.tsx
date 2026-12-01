import { useState } from "react";
import type { BookSummary } from "../api/types";
import { BookCover } from "./BookCover";
import { BOOK_ICONS } from "./bookIcons";
import { PALETTE } from "./BookMenu";

interface Props {
  book: BookSummary;
  onCancel(): void;
  /** Subtitle and symbol ("" removes); `color` only when it was changed. */
  onSubmit(subtitle: string, icon: string, color: string | null): void;
}

/** Symbol, subtitle and color of a cover, with a live preview. */
export function BookStyleDialog({ book, onCancel, onSubmit }: Props) {
  const [subtitle, setSubtitle] = useState(book.subtitle ?? "");
  const [icon, setIcon] = useState(book.icon ?? "book-open");
  const [color, setColor] = useState(book.color);
  const submit = () => onSubmit(subtitle.trim(), icon, color !== book.color ? color : null);

  return (
    <div className="shelf-overlay" onClick={onCancel}>
      <div
        className="shelf-dialog style-dialog"
        role="dialog"
        aria-label="Einband gestalten"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
      >
        <h2>Einband gestalten</h2>
        <div className="style-dialog-body">
          <div className="style-preview">
            <BookCover book={{ ...book, subtitle: subtitle.trim() || null, icon, color }} size="large" />
          </div>
          <div className="style-fields">
            <label className="field">
              <span>Untertitel</span>
              <input
                autoFocus
                maxLength={120}
                placeholder="z. B. Systeme, Dienste und Anleitungen"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submit()}
              />
            </label>
            <div className="field">
              <span>Symbol</span>
              <div className="icon-grid" role="radiogroup" aria-label="Symbol">
                {BOOK_ICONS.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={icon === id}
                    aria-label={label}
                    title={label}
                    className={icon === id ? "on" : ""}
                    onClick={() => setIcon(id)}
                  >
                    <Icon size={18} strokeWidth={1.6} />
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <span>Farbe</span>
              <div className="swatch-row">
                {PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Farbe ${c}`}
                    aria-pressed={color.toLowerCase() === c}
                    className="swatch"
                    style={{ background: c }}
                    onClick={() => setColor(c)}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className="shelf-dialog-actions">
          <button type="button" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="button" className="btn-primary" onClick={submit}>
            Übernehmen
          </button>
        </div>
      </div>
    </div>
  );
}
