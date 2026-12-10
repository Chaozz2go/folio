import { ChevronLeft, ChevronRight, Lock, Minimize2, PencilLine } from "lucide-react";
import type { LockInfo } from "../api/types";
import { lockMessage, type LockState } from "./usePageLock";

/** Full screen: a bar at the top with the title and the page turns. */
export function FullscreenBar({
  shown,
  title,
  pageTitle,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onExit,
}: {
  /** Shown for a moment on entering, then only near the top edge. */
  shown: boolean;
  title: string;
  pageTitle: string | undefined;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onExit: () => void;
}) {
  return (
    <div className={`fullscreen-bar${shown ? " shown" : ""}`} role="toolbar" aria-label="Vollbild">
      <button type="button" className="icon-btn" aria-label="Vorige Seite" disabled={!hasPrev} onClick={onPrev}>
        <ChevronLeft size={18} />
      </button>
      <span className="fullscreen-title">
        {title}
        {pageTitle !== undefined && <> · {pageTitle}</>}
      </span>
      <button type="button" className="icon-btn" aria-label="Nächste Seite" disabled={!hasNext} onClick={onNext}>
        <ChevronRight size={18} />
      </button>
      <button type="button" className="fullscreen-exit" onClick={onExit}>
        <Minimize2 size={15} />
        Vollbild beenden
      </button>
    </div>
  );
}

/** The notes above a page of a shared shelf: who has it, lost locks, editing ended when idle. */
export function LockBanners({
  markdown,
  shared,
  editing,
  lock,
  editedByOther,
  idleNote,
  onRetry,
  onTakeOver,
  onReadOnly,
  onIdleNoteSeen,
}: {
  /** The open page is a Markdown page (only those are locked). */
  markdown: boolean;
  shared: boolean;
  editing: boolean;
  lock: LockState;
  editedByOther: LockInfo | undefined;
  idleNote: boolean;
  onRetry: () => void;
  onTakeOver: () => void;
  onReadOnly: () => void;
  onIdleNoteSeen: () => void;
}) {
  return (
    <>
      {shared && markdown && editing && lock.kind === "taken" && (
        <div className="lock-banner" role="status">
          <Lock size={16} />
          <span>{lockMessage(lock.by)} Du kannst sie lesen; bearbeiten geht, sobald sie fertig ist.</span>
          <button type="button" onClick={onRetry}>
            Erneut versuchen
          </button>
          <button type="button" onClick={onTakeOver}>
            Sperre aufheben…
          </button>
          <button type="button" onClick={onReadOnly}>
            Nur lesen
          </button>
        </div>
      )}
      {idleNote && !editing && (
        <div className="lock-banner info" role="status">
          <Lock size={16} />
          <span>Bearbeiten nach 15 Minuten ohne Eingabe beendet; alles ist gespeichert und die Seite für die anderen wieder frei.</span>
          <button type="button" onClick={onIdleNoteSeen}>
            OK
          </button>
        </div>
      )}
      {shared && markdown && editing && (lock.kind === "lost" || lock.kind === "error") && (
        <div className="lock-banner" role="alert">
          <Lock size={16} />
          <span>
            {lock.kind === "lost"
              ? "Die Sperre dieser Seite ist abgelaufen und jemand anderes bearbeitet sie jetzt. Deine letzten Änderungen findest du im Verlauf."
              : `Die Seite konnte nicht gesperrt werden: ${lock.message}`}
          </span>
          <button type="button" onClick={onRetry}>
            Erneut versuchen
          </button>
        </div>
      )}
      {shared && markdown && !editing && editedByOther && (
        <div className="lock-banner info" role="status">
          <PencilLine size={16} />
          <span>{lockMessage(editedByOther)} Änderungen erscheinen hier von selbst.</span>
        </div>
      )}
    </>
  );
}
