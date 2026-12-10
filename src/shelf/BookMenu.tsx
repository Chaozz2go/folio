import { useFitMenu } from "../ui/useFitMenu";
import { useEffect } from "react";

/** Muted book colors, the same as new books get (see names.rs). */
export const PALETTE = ["#2f5d4a", "#2b3442", "#e8e1d3", "#7a2e3a", "#24555e", "#b5853f", "#4b3d5e", "#8fa58a"];

interface Props {
  x: number;
  y: number;
  /** Opens the book in a tab of its own (next to the ones already open). */
  onOpenInNewTab?(): void;
  /** Opens the book in a new tab beside the one in front. */
  onOpenBeside?(): void;
  hasCover: boolean;
  /** Offers "Einband gestalten…" (symbol and subtitle). */
  onStyle?(): void;
  /** The book is a favorite: the entry removes it, else adds it. */
  favorite?: boolean;
  onToggleFavorite?(): void;
  /** The book is part of the backups: the entry takes it out, else puts it back. */
  backup?: boolean;
  onToggleBackup?(): void;
  /** Locked against changes by mistake: the entry takes the lock off, else locks it. */
  locked?: boolean;
  onToggleLock?(): void;
  onRename(): void;
  onRegal(): void;
  /** Moves the book to the other area; its label says where. */
  onMoveArea?(): void;
  moveAreaLabel?: string;
  onChangeCover(): void;
  onRemoveCover(): void;
  onColor(color: string): void;
  onReveal(): void;
  onExport(): void;
  onDelete(): void;
  onClose(): void;
}

export function BookMenu(p: Props) {
  const { onClose } = p;
  const fit = useFitMenu<HTMLDivElement>(p.x, p.y);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const act = (fn: () => void) => () => {
    onClose();
    fn();
  };

  return (
    <>
      <div
        className="book-menu-backdrop"
        onMouseDown={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div className="book-menu" role="menu" ref={fit.ref} style={fit.style}>
        {p.onOpenInNewTab && (
          <button type="button" role="menuitem" onClick={act(p.onOpenInNewTab)}>
            In neuem Tab öffnen
          </button>
        )}
        {p.onOpenBeside && (
          <button type="button" role="menuitem" onClick={act(p.onOpenBeside)}>
            Nebeneinander öffnen
          </button>
        )}
        <button type="button" role="menuitem" onClick={act(p.onRename)}>
          Umbenennen
        </button>
        {p.onStyle && (
          <button type="button" role="menuitem" onClick={act(p.onStyle)}>
            Einband gestalten…
          </button>
        )}
        {p.onToggleFavorite && (
          <button type="button" role="menuitem" onClick={act(p.onToggleFavorite)}>
            {p.favorite ? "Aus Favoriten entfernen" : "Zu Favoriten hinzufügen"}
          </button>
        )}
        <button type="button" role="menuitem" onClick={act(p.onRegal)}>
          In Regal stellen…
        </button>
        {p.onMoveArea && (
          <button type="button" role="menuitem" onClick={act(p.onMoveArea)}>
            {p.moveAreaLabel}
          </button>
        )}
        <button type="button" role="menuitem" onClick={act(p.onChangeCover)}>
          Cover ändern…
        </button>
        {p.hasCover && (
          <button type="button" role="menuitem" onClick={act(p.onRemoveCover)}>
            Cover entfernen
          </button>
        )}
        {p.onToggleBackup && (
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={p.backup !== false}
            className="book-menu-check"
            title="Große Bücher (z. B. Hefte) lassen sich aus den Sicherungen nehmen."
            onClick={act(p.onToggleBackup)}
          >
            <span className="book-menu-checkmark" aria-hidden="true">
              {p.backup !== false ? "✓" : ""}
            </span>
            In Sicherungen aufnehmen
          </button>
        )}
        {p.onToggleLock && (
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={!!p.locked}
            className="book-menu-check"
            title="Gesperrte Bücher ändern sich erst nach einer Nachfrage, damit nichts aus Versehen passiert."
            onClick={act(p.onToggleLock)}
          >
            <span className="book-menu-checkmark" aria-hidden="true">
              {p.locked ? "✓" : ""}
            </span>
            Buch sperren
          </button>
        )}
        <div className="book-menu-label">Farbe</div>
        <div className="book-menu-swatches">
          {PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Farbe ${c}`}
              className="book-menu-swatch"
              style={{ background: c }}
              onClick={act(() => p.onColor(c))}
            />
          ))}
        </div>
        <button type="button" role="menuitem" onClick={act(p.onExport)}>
          Exportieren (PDF / Word)…
        </button>
        <button type="button" role="menuitem" onClick={act(p.onReveal)}>
          Im Explorer zeigen
        </button>
        <button type="button" role="menuitem" className="danger" onClick={act(p.onDelete)}>
          Löschen
        </button>
      </div>
    </>
  );
}
