import type { LockInfo } from "../api/types";
import { ConfirmDialog } from "../ui/ConfirmDialog";

/** Someone else has the page: take their lock over and edit it oneself? */
export function TakeOverDialog({ by, onCancel, onConfirm }: { by: LockInfo; onCancel: () => void; onConfirm: () => void }) {
  return (
    <ConfirmDialog
      label="Sperre aufheben"
      message={`Die Sperre von ${by.user} aufheben und die Seite selbst bearbeiten?`}
      detail={`Nur tun, wenn ${by.user} nicht mehr daran arbeitet (z. B. die Seite offen gelassen hat). Was ${by.user} noch nicht gespeichert hat, wird dann nicht mehr gespeichert.`}
      confirmLabel="Sperre aufheben"
      danger
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}

/** The book is locked against changes by mistake: change it anyway, this time? */
export function UnlockBookDialog({ title, onAnswer }: { title: string; onAnswer: (ok: boolean) => void }) {
  return (
    <ConfirmDialog
      label="Buch gesperrt"
      message={`„${title}“ ist gesperrt, damit nichts aus Versehen geändert wird. Trotzdem bearbeiten? Sobald du das Buch verlässt, ist es wieder gesperrt; ganz aufheben geht im Buchmenü.`}
      confirmLabel="Für diesmal entsperren"
      onCancel={() => onAnswer(false)}
      onConfirm={() => onAnswer(true)}
    />
  );
}

/** Saving failed while the window was closing: close anyway? */
export function CloseAnywayDialog({ detail, onCancel, onConfirm }: { detail: string; onCancel: () => void; onConfirm: () => void }) {
  return (
    <ConfirmDialog
      label="Schließen"
      message="Änderungen konnten nicht gespeichert werden. Trotzdem schließen?"
      detail={detail}
      confirmLabel="Trotzdem schließen"
      danger
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}
