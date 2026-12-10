import { useEffect, useState } from "react";
import { disable as autostartOff, enable as autostartOn, isEnabled as autostartIsOn } from "@tauri-apps/plugin-autostart";
import { isPortable, setTray, trayEnabled } from "../api/shelf";
import { globalNoteOn, setGlobalNote, setSystemNotifications, systemNotificationsOn } from "../ui/prefs";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Einstellungen → Allgemein: Folio in the notification area, at login, notifications, Ctrl+Alt+N. */
export function BackgroundSettings() {
  const [tray, setTrayOn] = useState(false);
  const [atLogin, setAtLogin] = useState(false);
  const [notes, setNotes] = useState(systemNotificationsOn);
  const [keys, setKeys] = useState(globalNoteOn);
  const [error, setError] = useState<string | null>(null);
  // The portable version leaves nothing on the computer (no entry for starting with Windows).
  const [portable, setPortable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve()
      .then(() => trayEnabled())
      .then((on) => !cancelled && setTrayOn(!!on))
      .catch(() => {});
    void Promise.resolve()
      .then(() => isPortable())
      .then((p) => !cancelled && setPortable(!!p))
      .catch(() => {});
    void Promise.resolve()
      .then(() => autostartIsOn())
      .then((on) => !cancelled && setAtLogin(!!on))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const switchTray = async (on: boolean) => {
    setError(null);
    try {
      await setTray(on);
      setTrayOn(on);
    } catch (e) {
      setError(`Ließ sich nicht umstellen: ${errText(e)}`);
    }
  };
  const switchLogin = async (on: boolean) => {
    setError(null);
    try {
      await (on ? autostartOn() : autostartOff());
      setAtLogin(on);
    } catch (e) {
      setError(`„Mit Windows starten“ ließ sich nicht umstellen: ${errText(e)}`);
    }
  };

  return (
    <section className="lib-card">
      <h2>Im Hintergrund</h2>
      <p>
        Läuft Folio im Infobereich (unten rechts neben der Uhr) weiter, kommen Erinnerungen, Erwähnungen und Sicherungen auch bei
        geschlossenem Fenster. Ein Klick auf das Symbol öffnet Folio wieder, <strong>Beenden</strong> im Menü des Symbols schließt es ganz.
      </p>
      <label className="switch-row">
        <input type="checkbox" checked={tray} onChange={(e) => void switchTray(e.target.checked)} />
        <span>Beim Schließen im Infobereich weiterlaufen</span>
      </label>
      {!portable && (
        <label className="switch-row">
          <input type="checkbox" checked={atLogin} onChange={(e) => void switchLogin(e.target.checked)} />
          <span>Mit Windows starten</span>
        </label>
      )}
      <label className="switch-row">
        <input
          type="checkbox"
          checked={notes}
          onChange={(e) => {
            setSystemNotifications(e.target.checked);
            setNotes(e.target.checked);
          }}
        />
        <span>Windows-Benachrichtigungen für fällige Aufgaben und Erwähnungen</span>
      </label>
      <label className="switch-row">
        <input
          type="checkbox"
          checked={keys}
          onChange={(e) => {
            setGlobalNote(e.target.checked);
            setKeys(e.target.checked);
          }}
        />
        <span>Strg+Alt+N auch in anderen Programmen</span>
      </label>
      <p className="lib-note">
        Strg+Alt+N gilt nach dem nächsten Start von Folio. Belegt ein anderes Programm die Tasten schon, geht es nur in Folio.
      </p>
      {atLogin && !tray && !portable && (
        <p className="lib-note">Tipp: Mit „Im Infobereich weiterlaufen“ startet Folio unauffällig, ohne Fenster.</p>
      )}
      {error && (
        <div className="backup-problem" role="alert">
          {error}
        </div>
      )}
    </section>
  );
}
