import { useEffect, useRef, useState } from "react";
import { Archive, AtSign, Bell as BellIcon, CalendarClock, Download, ListChecks } from "lucide-react";
import type { MyMention } from "../api/types";
import type { Update } from "./updateCheck";
import { mentionKey } from "./mentions";
import "./bell.css";

interface Props {
  /** Mentions not yet marked as seen. */
  mentions: MyMention[];
  /** Tasks due today or late. */
  urgent: number;
  /** The user's pages whose Prüfdatum has come. */
  reviews?: number;
  /** What is wrong with the backups, or null. */
  backup: string | null;
  onMention(m: MyMention): void;
  onTasks(): void;
  onBackups(): void;
  /** A newer Folio on GitHub, or null. */
  update?: Update | null;
  onUpdate?(): void;
}

/** The bell in the title bar: what wants attention, in one list. */
export function Bell({ mentions, urgent, reviews = 0, backup, onMention, onTasks, onBackups, update, onUpdate }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  // One per entry in the list (the due tasks are one entry).
  const count = mentions.length + (urgent > 0 ? 1 : 0) + (reviews > 0 ? 1 : 0) + (backup ? 1 : 0) + (update ? 1 : 0);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Only the list closes (not the editor's or the search's Escape as well).
      e.stopPropagation();
      setOpen(false);
      btn.current?.focus();
    };
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  const go = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div className="bell" ref={box}>
      <button
        ref={btn}
        type="button"
        className="icon-btn bell-btn"
        aria-haspopup="dialog"
        aria-label={count ? `Benachrichtigungen (${count} neu)` : "Benachrichtigungen"}
        aria-expanded={open}
        title="Benachrichtigungen"
        onClick={() => setOpen((o) => !o)}
      >
        <BellIcon size={18} strokeWidth={1.7} />
        {count > 0 && <span className="bell-dot" aria-hidden="true" />}
      </button>
      {open && (
        <div className="bell-list" role="dialog" aria-label="Benachrichtigungen">
          <h3>Benachrichtigungen</h3>
          {count === 0 && <p className="bell-empty">Nichts Neues.</p>}
          {backup && (
            <button type="button" className="bell-item warn" onClick={go(onBackups)}>
              <Archive size={16} />
              <span>
                <strong>Backup prüfen</strong>
                <small>{backup}</small>
              </span>
            </button>
          )}
          {update && (
            <button type="button" className="bell-item" onClick={go(() => onUpdate?.())}>
              <Download size={16} />
              <span>
                <strong>Folio {update.version} ist da</strong>
                <small>Zum Herunterladen öffnen. Deine Bücher und Einstellungen bleiben, wo sie sind.</small>
              </span>
            </button>
          )}
          {urgent > 0 && (
            <button type="button" className="bell-item" onClick={go(onTasks)}>
              <ListChecks size={16} />
              <span>
                <strong>{urgent === 1 ? "1 Aufgabe ist" : `${urgent} Aufgaben sind`} fällig oder überfällig</strong>
                <small>Meine Aufgaben</small>
              </span>
            </button>
          )}
          {reviews > 0 && (
            <button type="button" className="bell-item" onClick={go(onTasks)}>
              <CalendarClock size={16} />
              <span>
                <strong>{reviews === 1 ? "1 Seite sollte" : `${reviews} Seiten sollten`} geprüft werden</strong>
                <small>Meine Aufgaben › Seiten prüfen</small>
              </span>
            </button>
          )}
          {mentions.map((m) => (
            <button type="button" key={`${mentionKey(m)}|${m.line}`} className="bell-item" onClick={go(() => onMention(m))}>
              <AtSign size={16} />
              <span>
                <strong>{m.by ? `${m.by} hat dich erwähnt` : `Erwähnt in „${m.pageTitle}“`}</strong>
                <small>
                  {m.bookTitle} › {m.pageTitle}: {m.text}
                </small>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
