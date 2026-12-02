import { useCallback, useEffect, useState } from "react";
import { backupInfo } from "../api/shelf";
import type { BackupInfo } from "../api/types";

/** Backups older than this count as missing (Folio backs up once a day when it starts). */
export const STALE_MS = 3 * 24 * 60 * 60 * 1000;
/** The day's backup runs in the background right after the start: look a little later. */
const FIRST_LOOK_MS = 20_000;
const EVERY_MS = 30 * 60 * 1000;
const CHANGED = "folio:backup-changed";

/** Tells the backup watch to look again (after a backup or a new folder). */
export function backupChanged() {
  window.dispatchEvent(new Event(CHANGED));
}

/** What is wrong with the backups, or null when they look fine. */
export function backupProblem(info: BackupInfo | null, now = Date.now()): string | null {
  if (!info) return null;
  if (!info.reachable) return `Der Backup-Ordner ${info.dir} ist nicht erreichbar. Ist das Laufwerk oder der USB-Stick angeschlossen?`;
  if (info.last === null) return "Es gibt noch keine Sicherung deines Bücherregals.";
  const days = Math.floor((now - info.last) / 86_400_000);
  if (now - info.last > STALE_MS) return `Die letzte Sicherung ist ${days} Tage alt.`;
  return null;
}

/** The backup state of the open shelf, checked a moment after the start and then every half hour. */
export function useBackupInfo(shelfPath: string | null, delay = FIRST_LOOK_MS) {
  const [info, setInfo] = useState<BackupInfo | null>(null);
  const load = useCallback(() => {
    Promise.resolve()
      .then(() => backupInfo())
      .then(
        (i) => setInfo(i ?? null),
        () => setInfo(null),
      );
  }, []);
  useEffect(() => {
    if (!shelfPath) return;
    setInfo(null);
    const first = setTimeout(load, delay);
    const every = setInterval(load, EVERY_MS);
    window.addEventListener(CHANGED, load);
    return () => {
      clearTimeout(first);
      clearInterval(every);
      window.removeEventListener(CHANGED, load);
    };
  }, [shelfPath, load, delay]);
  return { info, reload: load };
}
