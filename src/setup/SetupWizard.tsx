import { ProgramFolderNote } from "./ProgramFolderNote";
import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Archive, ArrowLeft, ArrowRight, Check, FolderOpen, FolderPlus, User, Users } from "lucide-react";
import { setBackupPath, setTeamPath, setUserName, teamInfo } from "../api/shelf";
import { useApp } from "../state/AppState";
import "./setup.css";

/** What the assistant starts from: the current settings when it runs again. */
export interface SetupValues {
  name: string;
  shelf: string | null;
  /** A chosen backup folder; null: next to the shelf. */
  backup: string | null;
  team: string | null;
}

interface Props {
  /** Prefilled values (running again from the settings). */
  initial?: SetupValues;
  /** Offers "Abbrechen" (running again); with `firstRun` "Später" (`off`: not at the start any more). */
  onCancel?(off?: boolean): void;
  /** Opened by itself at the start of a new installation: "Später" and "nicht mehr anzeigen". */
  firstRun?: boolean;
  onDone?(): void;
}

const STEPS = ["Name", "Bücherregal", "Backups", "Team"] as const;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const trimSlash = (p: string) => p.replace(/[\\/]+$/, "");

/** Asks for a folder; null when cancelled. */
async function pickFolder(title: string): Promise<string | null> {
  const chosen = await open({ directory: true, title });
  return typeof chosen === "string" ? chosen : null;
}

/** Name, shelf folder, backup folder and (optionally) the team folder, one step at a time. */
export function SetupWizard({ initial, onCancel, onDone, firstRun }: Props) {
  const [off, setOff] = useState(false);
  const { setShelfPath, refreshTeam } = useApp();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(initial?.name ?? "");
  const [loginName, setLoginName] = useState("");
  const [shelf, setShelf] = useState<string | null>(initial?.shelf ?? null);
  const [backup, setBackup] = useState<string | null>(initial?.backup ?? null);
  const [ownBackup, setOwnBackup] = useState(!!initial?.backup);
  const [team, setTeam] = useState<string | null>(initial?.team ?? null);
  const [withTeam, setWithTeam] = useState(!!initial?.team);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initial) return;
    // The login name as a suggestion (never let a failure here block the first start).
    Promise.resolve()
      .then(() => teamInfo())
      .then(
        (t) => {
          if (!t) return;
          setLoginName(t.loginName);
          setName((n) => n || t.userName);
        },
        () => {},
      );
  }, [initial]);

  const choose = async (title: string, apply: (p: string) => void, subfolder?: string) => {
    setError(null);
    try {
      const p = await pickFolder(title);
      if (p) apply(subfolder ? `${trimSlash(p)}/${subfolder}` : p);
    } catch (e) {
      setError(errText(e));
    }
  };

  const canGoOn = [true, !!shelf, !ownBackup || !!backup, !withTeam || !!team][step];

  const finish = async () => {
    if (!shelf) return;
    setBusy(true);
    setError(null);
    try {
      await setUserName(name.trim());
      // Before the shelf opens: opening it makes the day's backup.
      await setBackupPath(ownBackup ? backup : null);
      const newTeam = withTeam ? team : null;
      if (newTeam !== (initial?.team ?? null)) await setTeamPath(newTeam);
      // Last: on the first start this replaces the assistant with the shelf.
      if (shelf !== initial?.shelf) await setShelfPath(shelf);
      await refreshTeam?.();
      onDone?.();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const defaultBackup = shelf ? `${trimSlash(shelf)} Sicherungen` : "neben dem Bücherregal";

  return (
    <div className="setup" role="dialog" aria-label="Einrichtung">
      <div className="setup-card">
        <header className="setup-head">
          <h1>{initial && !firstRun ? "Einrichtung" : "Willkommen bei Folio"}</h1>
          <p>
            {firstRun
              ? "Vier kurze Fragen, dann ist alles eingerichtet. Dein Bücherregal steht schon bereit, mit einem Buch, das Folio erklärt."
              : initial
                ? "Ändere, was du möchtest; der Rest bleibt, wie er ist."
                : "Vier kurze Fragen, dann kann es losgehen."}
          </p>
          <ol className="setup-steps" aria-label="Schritte">
            {STEPS.map((label, i) => (
              <li key={label} className={i === step ? "on" : i < step ? "done" : undefined} aria-current={i === step ? "step" : undefined}>
                <span className="setup-dot">{i < step ? <Check size={12} strokeWidth={3} /> : i + 1}</span>
                {label}
              </li>
            ))}
          </ol>
        </header>

        <section className="setup-body">
          {step === 0 && (
            <>
              <h2>
                <User size={18} /> Wie heißt du?
              </h2>
              <p>Dein Name steht bei deinen Änderungen („Zuletzt geändert von …“), bei Aufgaben und, im Team, bei gesperrten Seiten.</p>
              <input
                className="setup-input"
                aria-label="Dein Name"
                placeholder={loginName || "Vor- und Nachname"}
                value={name}
                autoFocus
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && setStep(1)}
              />
              {loginName && !name.trim() && <p className="setup-hint">Leer gelassen steht dort dein Anmeldename „{loginName}“.</p>}
            </>
          )}

          {step === 1 && (
            <>
              <h2>
                <FolderOpen size={18} /> Wo soll dein Bücherregal liegen?
              </h2>
              <p>
                Deine Bücher sind ganz normale Ordner und Markdown-Dateien. Du kannst einen neuen Ordner anlegen oder einen vorhandenen
                nehmen.
              </p>
              <div className="setup-choices">
                <button type="button" onClick={() => void choose("Wo soll der Regal-Ordner angelegt werden?", setShelf, "Bücherregal")}>
                  <FolderPlus size={16} /> Neuen Regal-Ordner anlegen
                </button>
                <button type="button" onClick={() => void choose("Ordner mit deinem Bücherregal", setShelf)}>
                  <FolderOpen size={16} /> Bestehenden Ordner wählen
                </button>
              </div>
              {shelf && (
                <p className="setup-chosen">
                  <Check size={15} /> <span>{shelf}</span>
                </p>
              )}
              {shelf && <ProgramFolderNote path={shelf} onUse={setShelf} />}
            </>
          )}

          {step === 2 && (
            <>
              <h2>
                <Archive size={18} /> Wohin sollen die Backups?
              </h2>
              <p>Folio sichert dein Bücherregal einmal am Tag als ZIP-Datei und hebt die letzten 14 auf.</p>
              <div className="setup-options" role="radiogroup" aria-label="Backup-Ordner">
                <label className={!ownBackup ? "on" : undefined}>
                  <input type="radio" name="backup" checked={!ownBackup} onChange={() => setOwnBackup(false)} />
                  <span>
                    <strong>Neben dem Bücherregal</strong>
                    <small>{defaultBackup}</small>
                  </span>
                </label>
                <label className={ownBackup ? "on" : undefined}>
                  <input type="radio" name="backup" checked={ownBackup} onChange={() => setOwnBackup(true)} />
                  <span>
                    <strong>Eigener Ordner</strong>
                    <small>Am sichersten auf einem anderen Laufwerk, einem USB-Stick oder in OneDrive.</small>
                  </span>
                </label>
              </div>
              {ownBackup && (
                <div className="setup-sub">
                  <button type="button" onClick={() => void choose("Ordner für die Backups", setBackup)}>
                    <FolderOpen size={16} /> {backup ? "Anderen Ordner wählen…" : "Ordner wählen…"}
                  </button>
                  {backup && (
                    <p className="setup-chosen">
                      <Check size={15} /> <span>{backup}</span>
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <h2>
                <Users size={18} /> Arbeitest du mit anderen zusammen?
              </h2>
              <p>
                Ein Team-Ordner, meist auf einem Netzlaufwerk, ist ein zweites Bücherregal, das alle im Team sehen und bearbeiten. Deine
                eigenen Bücher bleiben privat. Das geht auch später unter Einstellungen.
              </p>
              <div className="setup-options" role="radiogroup" aria-label="Team">
                <label className={!withTeam ? "on" : undefined}>
                  <input type="radio" name="team" checked={!withTeam} onChange={() => setWithTeam(false)} />
                  <span>
                    <strong>Nur für mich</strong>
                    <small>{initial?.team ? "Den Team-Ordner trennen." : "Kein Team-Ordner, vielleicht später."}</small>
                  </span>
                </label>
                <label className={withTeam ? "on" : undefined}>
                  <input type="radio" name="team" checked={withTeam} onChange={() => setWithTeam(true)} />
                  <span>
                    <strong>Team-Ordner verbinden</strong>
                    <small>Dann wechselst du oben links zwischen „Privat“ und „Team“.</small>
                  </span>
                </label>
              </div>
              {withTeam && (
                <div className="setup-sub">
                  <button type="button" onClick={() => void choose("Team-Ordner (z. B. auf dem Netzlaufwerk)", setTeam)}>
                    <FolderOpen size={16} /> {team ? "Anderen Ordner wählen…" : "Team-Ordner wählen…"}
                  </button>
                  {team && (
                    <p className="setup-chosen">
                      <Check size={15} /> <span>{team}</span>
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {error && (
            <p role="alert" className="setup-error">
              {error}
            </p>
          )}
        </section>

        <footer className="setup-foot">
          {onCancel && firstRun && (
            <>
              <button type="button" className="setup-cancel" onClick={() => onCancel(off)}>
                Später
              </button>
              <label className="setup-off">
                <input type="checkbox" checked={off} onChange={(e) => setOff(e.target.checked)} />
                Beim Start nicht mehr anzeigen
              </label>
            </>
          )}
          {onCancel && !firstRun && (
            <button type="button" className="setup-cancel" onClick={() => onCancel()}>
              Abbrechen
            </button>
          )}
          <span className="setup-count">
            Schritt {step + 1} von {STEPS.length}
          </span>
          {step > 0 && (
            <button type="button" onClick={() => setStep(step - 1)}>
              <ArrowLeft size={15} /> Zurück
            </button>
          )}
          {step < STEPS.length - 1 ? (
            <button type="button" className="setup-next" disabled={!canGoOn} onClick={() => setStep(step + 1)}>
              Weiter <ArrowRight size={15} />
            </button>
          ) : (
            <button type="button" className="setup-next" disabled={!canGoOn || busy} onClick={() => void finish()}>
              <Check size={15} /> {busy ? "Richte ein…" : initial ? "Übernehmen" : "Los geht's"}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
