import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  Archive,
  FileText,
  FolderInput,
  FolderOpen,
  Layers,
  Lightbulb,
  Monitor,
  Moon,
  Plus,
  Settings,
  Sun,
  WandSparkles,
} from "lucide-react";
import { deleteTemplate, listTemplates, readTemplate, renameTemplate, saveTemplate, setBackupPath } from "../api/shelf";
import { SetupWizard } from "../setup/SetupWizard";
import { backupChanged, backupProblem, useBackupInfo } from "../ui/backupWatch";
import { dayAndTime } from "../ui/time";
import { TemplateEditor } from "./TemplateEditor";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { useTheme, type Theme } from "../ui/theme";
import { setSpellcheck, spellcheckOn } from "../ui/prefs";
import { TeamSettings } from "./TeamSettings";
import { useApp } from "../state/AppState";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function LibraryHeader({ icon, title, subtitle }: { icon: ReactNode; title: string; subtitle: string }) {
  return (
    <header className="lib-header">
      <span className="lib-header-icon">{icon}</span>
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
    </header>
  );
}

/** The saved page templates: look at one, create, edit, rename and delete them. */
export function TemplatesPage({ onError }: { onError(message: string): void }) {
  const [names, setNames] = useState<string[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  /** Unsaved changes; switching away asks first. */
  const dirty = useRef(false);
  const [leaveTo, setLeaveTo] = useState<(() => void) | null>(null);

  const load = useCallback(
    (select?: string) => {
      listTemplates().then(
        (list) => {
          setNames(list);
          setChosen((c) => (select && list.includes(select) ? select : c && list.includes(c) ? c : (list[0] ?? null)));
        },
        (e) => onError(errText(e)),
      );
    },
    [onError],
  );
  useEffect(() => load(), [load]);

  useEffect(() => {
    if (!chosen) return setText(null);
    let cancelled = false;
    setText(null);
    readTemplate(chosen).then(
      (t) => !cancelled && setText(t),
      (e) => !cancelled && onError(errText(e)),
    );
    return () => {
      cancelled = true;
    };
  }, [chosen, onError]);

  /** Runs `go`, after asking when the open template has unsaved changes. */
  const guarded = (go: () => void) => {
    if (dirty.current) setLeaveTo(() => go);
    else go();
  };

  const save = (old: string | null) => async (name: string, markdown: string) => {
    if (old && old !== name) await renameTemplate(old, name);
    await saveTemplate(name, markdown);
    setCreating(false);
    dirty.current = false;
    load(name);
  };

  return (
    <div className="lib-page">
      <LibraryHeader
        icon={<Layers size={30} strokeWidth={1.4} />}
        title="Vorlagen"
        subtitle="Seitenvorlagen für neue Seiten: hier anlegen und bearbeiten, oder im Buch über das Seitenmenü „Als Vorlage speichern…“."
      />
      {names && names.length === 0 && !creating && (
        <div className="lib-empty">
          <Layers size={28} strokeWidth={1.3} />
          <p>Noch keine Vorlagen. Lege eine an, oder öffne eine Seite, die du öfter brauchst, und wähle im Seitenmenü „Als Vorlage speichern…“.</p>
          <button type="button" className="primary" onClick={() => setCreating(true)}>
            <Plus size={15} /> Neue Vorlage
          </button>
        </div>
      )}
      {names && (names.length > 0 || creating) && (
        <div className="templates">
          <div className="template-side">
            <button type="button" className="template-new" onClick={() => guarded(() => setCreating(true))}>
              <Plus size={15} /> Neue Vorlage
            </button>
            <ul className="template-list">
              {creating && (
                <li className="on">
                  <button type="button">
                    <FileText size={16} strokeWidth={1.6} />
                    <span>Neue Vorlage</span>
                  </button>
                </li>
              )}
              {names.map((n) => (
                <li key={n} className={!creating && n === chosen ? "on" : ""}>
                  <button
                    type="button"
                    onClick={() =>
                      guarded(() => {
                        setCreating(false);
                        setChosen(n);
                      })
                    }
                  >
                    <FileText size={16} strokeWidth={1.6} />
                    <span>{n}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {creating ? (
            <TemplateEditor
              key="new"
              name=""
              markdown={"# Titel\n\nText der Vorlage …\n"}
              startEditing
              taken={names}
              onSave={save(null)}
              onDiscard={() => {
                dirty.current = false;
                setCreating(false);
              }}
              onDirty={(d) => {
                dirty.current = d;
              }}
            />
          ) : (
            chosen &&
            text !== null && (
              <TemplateEditor
                key={chosen}
                name={chosen}
                markdown={text}
                taken={names}
                onSave={save(chosen)}
                onDelete={() => setConfirm(chosen)}
                onDirty={(d) => {
                dirty.current = d;
              }}
              />
            )
          )}
        </div>
      )}
      {confirm && (
        <ConfirmDialog
          label="Vorlage löschen"
          message={`Vorlage „${confirm}“ löschen?`}
          detail="Seiten, die schon aus ihr angelegt wurden, bleiben, wie sie sind."
          confirmLabel="Löschen"
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const n = confirm;
            setConfirm(null);
            dirty.current = false;
            deleteTemplate(n).then(() => load(), (e) => onError(errText(e)));
          }}
        />
      )}
      {leaveTo && (
        <ConfirmDialog
          label="Änderungen verwerfen"
          message="Die Vorlage hat ungespeicherte Änderungen. Verwerfen?"
          confirmLabel="Verwerfen"
          danger
          onCancel={() => setLeaveTo(null)}
          onConfirm={() => {
            const go = leaveTo;
            setLeaveTo(null);
            dirty.current = false;
            go();
          }}
        />
      )}
    </div>
  );
}

export function BackupsPage({
  backingUp,
  onBackup,
  onOpenBackups,
}: {
  backingUp: boolean;
  onBackup(): void;
  onOpenBackups(): void;
}) {
  const { shelfPath } = useApp();
  const { info, reload } = useBackupInfo(shelfPath, 0);
  const [error, setError] = useState<string | null>(null);
  const problem = backupProblem(info);

  const changeFolder = async (path: string | null) => {
    setError(null);
    try {
      await setBackupPath(path);
      reload();
      backupChanged();
    } catch (e) {
      setError(errText(e));
    }
  };
  const pick = async () => {
    try {
      const chosen = await openDialog({ directory: true, title: "Ordner für die Backups" });
      if (typeof chosen === "string") await changeFolder(chosen);
    } catch (e) {
      setError(errText(e));
    }
  };

  return (
    <div className="lib-page">
      <LibraryHeader
        icon={<Archive size={30} strokeWidth={1.4} />}
        title="Backups"
        subtitle="Folio sichert dein Bücherregal einmal täglich als ZIP. Die letzten 14 Sicherungen bleiben erhalten."
      />
      {(problem || error) && (
        <div className="backup-problem" role="alert">
          <AlertTriangle size={17} />
          <span>{error ?? problem}</span>
        </div>
      )}
      <div className="lib-cards">
        <section className="lib-card">
          <h2>Letzte Sicherung</h2>
          <p className="backup-last">
            {info?.last ? dayAndTime(info.last) : info ? "Noch keine" : "…"}
            {info && info.count > 0 && <small> · {info.count === 1 ? "1 Sicherung" : `${info.count} Sicherungen`} vorhanden</small>}
          </p>
          <button type="button" className="btn-primary" disabled={backingUp} onClick={onBackup}>
            <Archive size={16} />
            {backingUp ? "Sichere…" : "Jetzt sichern"}
          </button>
        </section>
        <section className="lib-card">
          <h2>Backup-Ordner</h2>
          <p className="lib-path">{info?.dir ?? "…"}</p>
          {info?.team ? (
            <p>Die Sicherungen des Team-Ordners liegen für alle gemeinsam neben ihm. Einen eigenen Ordner gibt es für dein privates Regal.</p>
          ) : (
            <p>{info?.custom ? "Ein eigener Ordner." : "Neben deinem Bücherregal."} Am sichersten auf einem anderen Laufwerk, einem USB-Stick oder in OneDrive.</p>
          )}
          <div className="lib-card-actions">
            <button type="button" onClick={onOpenBackups} disabled={!!info && !info.reachable}>
              <FolderOpen size={16} />
              Sicherungen öffnen
            </button>
            {!info?.team && (
              <button type="button" onClick={() => void pick()}>
                <FolderInput size={16} />
                Ordner ändern…
              </button>
            )}
            {info?.custom && !info.team && (
              <button type="button" onClick={() => void changeFolder(null)}>
                Wieder neben das Regal
              </button>
            )}
          </div>
          <p className="lib-note">Zum Wiederherstellen eine ZIP-Datei entpacken. Ältere Sicherungen bleiben im bisherigen Ordner liegen.</p>
        </section>
      </div>
    </div>
  );
}

const THEMES: { id: Theme; label: string; Icon: typeof Sun }[] = [
  { id: "system", label: "Automatisch", Icon: Monitor },
  { id: "light", label: "Hell", Icon: Sun },
  { id: "dark", label: "Dunkel", Icon: Moon },
];

export function SettingsPage({
  shelfPath,
  onChangeFolder,
  onCreateGuide,
}: {
  shelfPath: string | null;
  onChangeFolder(): void;
  /** Puts the introduction book on the shelf and opens it. */
  onCreateGuide(): void;
}) {
  const [theme, setTheme] = useTheme();
  const [spell, setSpell] = useState(spellcheckOn);
  const { team } = useApp();
  const inTeam = team?.area === "team";
  const [setup, setSetup] = useState(false);
  return (
    <div className="lib-page">
      {setup && (
        <div className="dialog-overlay">
          <SetupWizard
            initial={{
              name: team?.userName ?? "",
              shelf: team?.ownShelf ?? (inTeam ? null : shelfPath),
              backup: team?.backupPath ?? null,
              team: team?.teamPath ?? null,
            }}
            onCancel={() => setSetup(false)}
            onDone={() => {
              setSetup(false);
              backupChanged();
            }}
          />
        </div>
      )}
      <LibraryHeader
        icon={<Settings size={30} strokeWidth={1.4} />}
        title="Einstellungen"
        subtitle="Wo dein Bücherregal liegt und wie Folio aussieht."
      />
      <div className="lib-cards">
        <section className="lib-card">
          <h2>{inTeam ? "Geöffneter Ordner (Team)" : "Bücherregal-Ordner"}</h2>
          <p className="lib-path">{shelfPath}</p>
          {inTeam && <p>Ein anderer eigener Ordner bringt dich zurück zu „Privat“.</p>}
          <button type="button" onClick={onChangeFolder}>
            <FolderOpen size={16} />
            Regal-Ordner ändern…
          </button>
        </section>
        <TeamSettings />
        <section className="lib-card">
          <h2>Einrichtung</h2>
          <p>Name, Bücherregal, Backup-Ordner und Team-Ordner noch einmal Schritt für Schritt durchgehen.</p>
          <button type="button" onClick={() => setSetup(true)}>
            <WandSparkles size={16} />
            Einrichtungsassistent starten
          </button>
        </section>
        <section className="lib-card">
          <h2>Darstellung</h2>
          <p>„Automatisch“ folgt der Einstellung des Betriebssystems.</p>
          <div className="segmented" role="radiogroup" aria-label="Darstellung">
            {THEMES.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={theme === id}
                onClick={() => setTheme(id)}
              >
                <Icon size={15} />
                {label}
              </button>
            ))}
          </div>
        </section>
        <section className="lib-card">
          <h2>Rechtschreibprüfung</h2>
          <p>Unterstreicht Tippfehler beim Bearbeiten rot; ein Rechtsklick zeigt Vorschläge. In Codeblöcken ist sie immer aus.</p>
          <label className="switch-row">
            <input type="checkbox" checked={spell} onChange={(e) => { setSpellcheck(e.target.checked); setSpell(e.target.checked); }} />
            <span>Rechtschreibung prüfen</span>
          </label>
        </section>
        <section className="lib-card">
          <h2>Einführung</h2>
          <p>Das Buch „Willkommen bei Folio“ zeigt alles, was Folio kann, zum Ausprobieren. Es wird als neues Buch angelegt.</p>
          <button type="button" onClick={onCreateGuide}>
            <Lightbulb size={16} />
            Einführungsbuch anlegen
          </button>
        </section>
        <section className="lib-card">
          <h2>Tastenkürzel</h2>
          <dl className="shortcuts">
            <dt>Strg + K</dt>
            <dd>In allen Büchern suchen</dd>
            <dt>Strg + E</dt>
            <dd>Seite bearbeiten / fertig</dd>
            <dt>Strg + Mausrad</dt>
            <dd>Schrift größer oder kleiner</dd>
            <dt>Strg + / −, Strg + 0</dt>
            <dd>Schriftgröße ändern, zurücksetzen</dd>
            <dt>[[</dt>
            <dd>Verweis auf eine andere Seite einfügen</dd>
          </dl>
        </section>
      </div>
    </div>
  );
}
