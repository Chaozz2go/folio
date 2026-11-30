import { useEffect } from "react";

export const PALETTE = [
  "#c0392b",
  "#2980b9",
  "#27ae60",
  "#f39c12",
  "#8e44ad",
  "#16a085",
  "#d35400",
  "#2c3e50",
];

interface Props {
  x: number;
  y: number;
  hasCover: boolean;
  onRename(): void;
  onRegal(): void;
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
      <div className="book-menu" role="menu" style={{ left: p.x, top: p.y }}>
        <button type="button" role="menuitem" onClick={act(p.onRename)}>
          Umbenennen
        </button>
        <button type="button" role="menuitem" onClick={act(p.onRegal)}>
          In Regal stellen…
        </button>
        <button type="button" role="menuitem" onClick={act(p.onChangeCover)}>
          Cover ändern…
        </button>
        {p.hasCover && (
          <button type="button" role="menuitem" onClick={act(p.onRemoveCover)}>
            Cover entfernen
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
