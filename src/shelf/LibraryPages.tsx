import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  BookCopy,
  FileText,
  FlaskConical,
  FolderInput,
  FolderOpen,
  Globe,
  Layers,
  Lightbulb,
  Monitor,
  Moon,
  Plus,
  Settings,
  Sun,
  WandSparkles,
} from "lucide-react";
import {
  deleteTemplate,
  exportLesekopie,
  listBackupBooks,
  listTemplates,
  openBackupBook,
  openLesekopie,
  readTemplate,
  renameTemplate,
  restoreBackup,
  saveTemplate,
  setBackupPath,
  setBackupSchedule,
} from "../api/shelf";
import { ActivityLog } from "./ActivityLog";
import type { Lesekopie } from "../api/types";
import { SetupWizard } from "../setup/SetupWizard";
import { backupChanged, backupProblem, useBackupInfo } from "../ui/backupWatch";
import { dayAndTime } from "../ui/time";
import { TemplateEditor } from "./TemplateEditor";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { ProgramFolderNote } from "../setup/ProgramFolderNote";
import { useTheme, type Theme } from "../ui/theme";
import { NAV_CHOICES, navHidden, setNavShown, setSpellcheck, setUpdateCheck, spellcheckOn, updateCheckOn } from "../ui/prefs";
import { TeamSettings } from "./TeamSettings";
import { BackgroundSettings } from "./BackgroundSettings";
import { APP_VERSION } from "../version";
import { ImportNotesCard } from "../import/ImportNotesCard";
import { useApp } from "../state/AppState";
import { useDialogOverlay } from "../ui/useDialogOverlay";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * The head of every page left of the book: icon, title, one line on what the page is for,
 * and (right) the page's one main action, so it sits in the same place everywhere.
 */
export function LibraryHeader({ icon, title, subtitle, action }: { icon: ReactNode; title: string; subtitle: string; action?: ReactNode }) {
  return (
    <header className="lib-header">
      <span className="lib-header-icon">{icon}</span>
      <div className="lib-header-text">
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {action && <div className="lib-header-action">{action}</div>}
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
        subtitle="Seitenvorlagen für neue Seiten: hier anlegen und bearbeiten, oder im Buch über das Seitenmenü „Als Vorlage speichern…“. Platzhalter wie {{Server}} fragt Folio beim Anlegen ab; {{Datum}}, {{Ich}} und {{Titel}} füllen sich selbst."
        action={
          names && names.length > 0 ? (
            <button type="button" className="btn-primary" onClick={() => guarded(() => setCreating(true))}>
              <Plus size={16} /> Neue Vorlage
            </button>
          ) : undefined
        }
      />
      {names && names.length === 0 && !creating && (
        <div className="lib-empty">
          <Layers size={28} strokeWidth={1.3} />
          <p>
            Noch keine Vorlagen. Lege eine an, oder öffne eine Seite, die du öfter brauchst, und wähle im Seitenmenü „Als Vorlage
            speichern…“.
          </p>
          <button type="button" className="primary" onClick={() => setCreating(true)}>
            <Plus size={15} /> Neue Vorlage
          </button>
        </div>
      )}
      {names && (names.length > 0 || creating) && (
        <div className="templates">
          <div className="template-side">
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
            deleteTemplate(n).then(
              () => load(),
              (e) => onError(errText(e)),
            );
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

interface BackupProps {
  backingUp: boolean;
  onBackup(): void;
  onOpenBackups(): void;
  /** After a backup was put back: Folio starts afresh on the restored shelf. */
  /** The shelf was replaced (backup put back, books moved): Folio starts afresh, then shows `note`. */
  onRestored(note?: string): void;
}

export function BackupsPage(p: BackupProps) {
  return (
    <div className="lib-page">
      <LibraryHeader
        icon={<Archive size={30} strokeWidth={1.4} />}
        title="Backups"
        subtitle="Folio sichert dein Bücherregal einmal täglich als ZIP. Die letzten 14 Sicherungen bleiben erhalten."
      />
      <BackupsPanel {...p} />
    </div>
  );
}

/** Last backup, backup folder, and putting a backup back. */
/** How often Folio backs up on its own (hours; 0 = only by hand) and how many it keeps. */
const EVERY: [number, string][] = [
  [0, "Aus"],
  [1, "Stündlich"],
  [4, "Alle 4 Stunden"],
  [12, "Alle 12 Stunden"],
  [24, "Täglich"],
  [168, "Wöchentlich"],
];
const KEEP = [7, 14, 30, 60];

function BackupsPanel({ backingUp, onBackup, onOpenBackups, onRestored }: BackupProps) {
  const { shelfPath, team, requestLeave, openBook } = useApp();
  const { info, reload } = useBackupInfo(shelfPath, 0);
  /** A backup picked to open one book of it as a copy, and the books it holds. */
  const [opening, setOpening] = useState<{ path: string; books: { id: string; title: string }[] } | null>(null);
  const pickBookOf = async () => {
    setError(null);
    try {
      const chosen = await openDialog({
        title: "Sicherung wählen",
        defaultPath: info?.dir,
        filters: [{ name: "Folio-Sicherung", extensions: ["zip"] }],
      });
      if (typeof chosen !== "string") return;
      setOpening({ path: chosen, books: await listBackupBooks(chosen) });
    } catch (e) {
      setError(`Sicherung nicht lesbar: ${errText(e)}`);
    }
  };
  const openCopy = async (path: string, bookId: string) => {
    setOpening(null);
    try {
      const copy = await openBackupBook(path, bookId);
      openBook(copy.id);
    } catch (e) {
      setError(`Buch nicht geöffnet: ${errText(e)}`);
    }
  };
  const [error, setError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
  const pickBackup = async () => {
    setError(null);
    try {
      const chosen = await openDialog({
        title: "Sicherung einspielen",
        defaultPath: info?.dir,
        filters: [{ name: "Folio-Sicherung", extensions: ["zip"] }],
      });
      if (typeof chosen === "string") setRestoring(chosen);
    } catch (e) {
      setError(errText(e));
    }
  };
  const restore = (path: string) =>
    // The open pages are saved first: the restore replaces everything under them.
    requestLeave(() => {
      setBusy(true);
      restoreBackup(path).then(
        () => onRestored(),
        (e) => {
          setBusy(false);
          setError(`Sicherung nicht eingespielt: ${errText(e)}`);
        },
      );
    });
  /** A Lesekopie written just now (on a stick or in a folder), or being written. */
  const [copy, setCopy] = useState<Lesekopie | "busy" | null>(null);
  const writeCopy = async () => {
    setError(null);
    try {
      const folder = await openDialog({ directory: true, title: "Wohin mit der Lesekopie? (z. B. ein USB-Stick)" });
      if (typeof folder !== "string") return;
      setCopy("busy");
      setCopy(await exportLesekopie(folder));
    } catch (e) {
      setCopy(null);
      setError(`Lesekopie nicht gespeichert: ${errText(e)}`);
    }
  };
  const showCopy = (path: string) => void openLesekopie(path).catch((e) => setError(errText(e)));
  const fileName = (p: string) => p.split(/[\\/]/).pop() ?? p;
  // What was chosen here wins over the (slower) answer of the backend.
  const [chosen, setChosen] = useState<{ every: number; keep: number } | null>(null);
  const every = chosen?.every ?? info?.everyHours ?? 24;
  const keep = chosen?.keep ?? info?.keep ?? 14;
  const schedule = async (everyHours: number, keep: number) => {
    setError(null);
    setChosen({ every: everyHours, keep });
    try {
      await setBackupSchedule(everyHours, keep);
      reload();
      backupChanged();
    } catch (e) {
      setError(errText(e));
    }
  };

  return (
    <>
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
            {info?.last && info.lastBy && <> von {info.lastBy}</>}
            {info && info.count > 0 && <small> · {info.count === 1 ? "1 Sicherung" : `${info.count} Sicherungen`} vorhanden</small>}
          </p>
          {!!info?.notBackedUp?.length && (
            <p className="backup-kept-out">
              Nicht gesichert: {info.notBackedUp.map((b) => `${b.title} (${sizeText(b.bytes)})`).join(", ")}
            </p>
          )}
          <button type="button" className="btn-primary" disabled={backingUp} onClick={onBackup}>
            <Archive size={16} />
            {backingUp ? "Sichere…" : "Jetzt sichern"}
          </button>
        </section>
        <section className="lib-card">
          <h2>Automatisch sichern</h2>
          <div className="backup-schedule">
            <label>
              <span>Wie oft</span>
              <select
                aria-label="Automatisch sichern"
                value={String(every)}
                disabled={!info}
                onChange={(e) => void schedule(Number(e.target.value), keep)}
              >
                {EVERY.map(([h, label]) => (
                  <option key={h} value={h}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Aufbewahren</span>
              <select
                aria-label="Aufbewahren"
                value={String(keep)}
                disabled={!info}
                onChange={(e) => void schedule(every, Number(e.target.value))}
              >
                {KEEP.map((k) => (
                  <option key={k} value={k}>
                    {k} Sicherungen
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p>
            {every === 0
              ? "Folio sichert nur noch, wenn du auf „Jetzt sichern“ klickst."
              : `Folio sichert im Hintergrund, solange es läuft, aber nur, wenn sich seit der letzten etwas geändert hat, und behält die neuesten ${keep}. Ältere werden gelöscht.`}
            {info?.team && " Das gilt für alle im Team und steht im Team-Ordner."}
          </p>
        </section>
        <section className="lib-card">
          <h2>Backup-Ordner</h2>
          <p className="lib-path">{info?.dir ?? "…"}</p>
          {info?.team ? (
            <p>
              {info.custom ? "Ein eigener Ordner" : "Neben dem Team-Ordner"}; gilt für alle im Team. Am sichersten auf einem anderen Server
              oder NAS als der Team-Ordner selbst.
            </p>
          ) : (
            <p>
              {info?.custom ? "Ein eigener Ordner." : "Neben deinem Bücherregal."} Am sichersten auf einem anderen Laufwerk, einem USB-Stick
              oder in OneDrive.
            </p>
          )}
          <div className="lib-card-actions">
            <button type="button" onClick={onOpenBackups} disabled={!!info && !info.reachable}>
              <FolderOpen size={16} />
              Sicherungen öffnen
            </button>
            <button type="button" onClick={() => void pick()}>
              <FolderInput size={16} />
              Ordner ändern…
            </button>
            {info?.custom && (
              <button type="button" onClick={() => void changeFolder(null)}>
                {info.team ? "Wieder neben den Team-Ordner" : "Wieder neben das Regal"}
              </button>
            )}
          </div>
        </section>
        <section className="lib-card">
          <h2>Sicherung einspielen</h2>
          <p>
            Holt das ganze {team?.area === "team" ? "Team-Regal" : "Bücherregal"} auf den Stand einer Sicherung zurück. Der jetzige Stand
            wird vorher selbst als Sicherung abgelegt, so lässt sich das Einspielen rückgängig machen.
          </p>
          <button type="button" disabled={busy} onClick={() => void pickBackup()}>
            <ArchiveRestore size={16} />
            {busy ? "Spiele ein…" : "Sicherung einspielen…"}
          </button>
          <p>
            Nur nachsehen, was in einem Buch oder einer Akte stand? Das öffnet ein einzelnes Buch der Sicherung als Kopie neben dem
            jetzigen, samt Anhängen; alles andere bleibt, wie es ist.
          </p>
          <button type="button" disabled={busy} onClick={() => void pickBookOf()}>
            <BookCopy size={16} />
            Ein Buch daraus öffnen…
          </button>
        </section>
        <section className="lib-card">
          <h2>Lesekopie für den Notfall</h2>
          <p>
            Alle Bücher als einfache Webseiten, die jeder Browser öffnet: ohne Folio, ohne Netzwerk, mit Suche, Bildern und Anhängen. Für
            den Tag, an dem der PC, das Netzlaufwerk oder Folio selbst nicht will.
          </p>
          <p>
            {info?.lesekopie
              ? "Folio legt sie bei jeder Sicherung neben die Backups und hält sie aktuell."
              : "Folio legt sie bei jeder Sicherung neben die Backups. Nach der nächsten Sicherung ist sie da."}
          </p>
          <div className="lib-card-actions">
            {info?.lesekopie && (
              <button type="button" onClick={() => showCopy(info.lesekopie!)}>
                <Globe size={16} />
                Lesekopie öffnen
              </button>
            )}
            <button type="button" disabled={copy === "busy"} onClick={() => void writeCopy()}>
              <FolderInput size={16} />
              {copy === "busy" ? "Speichere…" : "Auf USB-Stick speichern…"}
            </button>
          </div>
          {copy && copy !== "busy" && (
            <p role="status">
              Gespeichert: {copy.books === 1 ? "1 Buch" : `${copy.books} Bücher`} mit{" "}
              {copy.pages === 1 ? "1 Seite" : `${copy.pages} Seiten`}.{" "}
              <button type="button" onClick={() => showCopy(copy.index)}>
                Öffnen
              </button>
            </p>
          )}
        </section>
      </div>
      {busy &&
        createPortal(
          // Nothing may be opened or edited while the shelf is swapped: it would land in the old one.
          <div className="restore-wait" role="alertdialog" aria-modal="true" aria-busy="true" aria-label="Sicherung wird eingespielt">
            <div className="restore-wait-box">
              <ArchiveRestore size={22} />
              <strong>Sicherung wird eingespielt …</strong>
              <span>Das kann bei einem großen Regal einige Minuten dauern. Bitte Folio nicht schließen.</span>
            </div>
          </div>,
          document.body,
        )}
      {opening && (
        <BackupBookPicker
          file={fileName(opening.path)}
          books={opening.books}
          onPick={(id) => void openCopy(opening.path, id)}
          onCancel={() => setOpening(null)}
        />
      )}
      {restoring && (
        <ConfirmDialog
          label="Sicherung einspielen"
          message={`Das ${team?.area === "team" ? "Team-Regal" : "Bücherregal"} durch „${fileName(restoring)}“ ersetzen?`}
          detail={
            (team?.area === "team" ? "Das gilt für das ganze Team; bitte vorher Bescheid geben. " : "") +
            "Alles, was seit dieser Sicherung geändert wurde, ist danach weg. Folio legt den jetzigen Stand vorher als eigene Sicherung („… vor Wiederherstellung“) in den Backup-Ordner."
          }
          confirmLabel="Einspielen"
          danger
          onCancel={() => setRestoring(null)}
          onConfirm={() => {
            const path = restoring;
            setRestoring(null);
            restore(path);
          }}
        />
      )}
    </>
  );
}

const THEMES: { id: Theme; label: string; Icon: typeof Sun }[] = [
  { id: "system", label: "Automatisch", Icon: Monitor },
  { id: "light", label: "Hell", Icon: Sun },
  { id: "dark", label: "Dunkel", Icon: Moon },
];

/** The areas of the settings, in the order of their navigation. */
export type SettingsTab = "allgemein" | "regale" | "sicherungen" | "protokoll" | "tasten";
const TABS: { id: SettingsTab; label: string }[] = [
  { id: "allgemein", label: "Allgemein" },
  { id: "regale", label: "Bücherregale" },
  { id: "sicherungen", label: "Sicherungen" },
  { id: "protokoll", label: "Protokoll" },
  { id: "tasten", label: "Tastenkürzel" },
];

export function SettingsPage({
  shelfPath,
  onChangeFolder,
  onCreateGuide,
  onCreateSample,
  onImported,
  initialTab = "allgemein",
  ...backups
}: {
  shelfPath: string | null;
  onChangeFolder(): void;
  /** Puts the introduction book on the shelf and opens it. */
  onCreateGuide(): void;
  /** Puts the sample book "Beispiel-Handbuch" on the shelf and opens it. */
  onCreateSample?(): void;
  /** A book came in from a folder of notes (the shelf reads its books again). */
  onImported?(): void;
  initialTab?: SettingsTab;
} & BackupProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [theme, setTheme] = useTheme();
  const [spell, setSpell] = useState(spellcheckOn);
  const [updates, setUpdates] = useState(updateCheckOn);
  const { team } = useApp();
  const inTeam = team?.area === "team";
  const [setup, setSetup] = useState(false);
  const overlay = useDialogOverlay();
  return (
    <div className="lib-page">
      {setup && (
        <div {...overlay}>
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
        subtitle="Wie Folio aussieht, wo deine Bücher liegen, Sicherungen und wer was gemacht hat."
      />
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Bereiche der Einstellungen">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-current={tab === t.id ? "page" : undefined}
              className={tab === t.id ? "active" : ""}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <div className="settings-content">
          {tab === "allgemein" && (
            <div className="lib-cards">
              <section className="lib-card">
                <h2>Darstellung</h2>
                <p>„Automatisch“ folgt der Einstellung des Betriebssystems.</p>
                <div className="segmented" role="radiogroup" aria-label="Darstellung">
                  {THEMES.map(({ id, label, Icon }) => (
                    <button key={id} type="button" role="radio" aria-checked={theme === id} onClick={() => setTheme(id)}>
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
                  <input
                    type="checkbox"
                    checked={spell}
                    onChange={(e) => {
                      setSpellcheck(e.target.checked);
                      setSpell(e.target.checked);
                    }}
                  />
                  <span>Rechtschreibung prüfen</span>
                </label>
              </section>
              <NavSettings />
              <BackgroundSettings />
              <section className="lib-card">
                <h2>Neue Versionen</h2>
                <p className="settings-version">
                  Installiert ist <strong>Folio {APP_VERSION}</strong>.
                </p>
                <p>
                  Fragt beim Start und einmal am Tag bei GitHub nach, ob es eine neuere Folio-Version gibt, und meldet sie in der Glocke.
                  Dabei wird nur die Versionsnummer abgefragt, nichts aus deinen Büchern verschickt.
                </p>
                <label className="switch-row">
                  <input
                    type="checkbox"
                    checked={updates}
                    onChange={(e) => {
                      setUpdateCheck(e.target.checked);
                      setUpdates(e.target.checked);
                    }}
                  />
                  <span>Nach neuen Versionen suchen</span>
                </label>
              </section>
              <section className="lib-card">
                <h2>Einrichtung</h2>
                <p>Name, Bücherregal, Backup-Ordner und Team-Ordner noch einmal Schritt für Schritt durchgehen.</p>
                <button type="button" onClick={() => setSetup(true)}>
                  <WandSparkles size={16} />
                  Einrichtungsassistent starten
                </button>
              </section>
              <section className="lib-card">
                <h2>Einführung</h2>
                <p>
                  Das Buch „Willkommen bei Folio“ erklärt alles, was Folio kann. Das „Beispiel-Handbuch“ ist ein kleines IT-Handbuch zum
                  Ausprobieren, mit Verweisen, Aufgaben, Tabellen, Code, Diagrammen und Anhängen. Beide werden als neues Buch angelegt.
                </p>
                <div className="lib-card-actions">
                  <button type="button" onClick={onCreateGuide}>
                    <Lightbulb size={16} />
                    Einführungsbuch anlegen
                  </button>
                  {onCreateSample && (
                    <button type="button" onClick={onCreateSample}>
                      <FlaskConical size={16} />
                      Beispielbuch anlegen
                    </button>
                  )}
                </div>
              </section>
              <ImportNotesCard onImported={onImported} />
            </div>
          )}
          {tab === "regale" && (
            <div className="lib-cards">
              <section className="lib-card">
                <h2>{inTeam ? "Geöffneter Ordner (Team)" : "Bücherregal-Ordner"}</h2>
                <p className="lib-path">{shelfPath}</p>
                {/* Only a note: a different folder is chosen below. */}
                {!inTeam && <ProgramFolderNote path={null} />}
                {inTeam && <p>Ein anderer eigener Ordner bringt dich zurück zu „Privat“.</p>}
                <button type="button" onClick={onChangeFolder}>
                  <FolderOpen size={16} />
                  Regal-Ordner ändern…
                </button>
              </section>
              <TeamSettings />
            </div>
          )}
          {tab === "sicherungen" && <BackupsPanel {...backups} />}
          {tab === "protokoll" && <ActivityLog />}
          {tab === "tasten" && (
            <div className="lib-cards">
              <section className="lib-card">
                <h2>Tastenkürzel</h2>
                <dl className="shortcuts">
                  <dt>Strg + K</dt>
                  <dd>In allen Büchern suchen</dd>
                  <dt>Strg + Alt + N</dt>
                  <dd>Notiz des Tages</dd>
                  <dt>Strg + E</dt>
                  <dd>Seite bearbeiten / fertig</dd>
                  <dt>Strg + F, Strg + H</dt>
                  <dd>In der Seite suchen, ersetzen</dd>
                  <dt>Umschalt + Enter</dt>
                  <dd>Neue Zeile im selben Absatz</dd>
                  <dt>Bild ↓ / Bild ↑</dt>
                  <dd>Am Seitenende / -anfang weiterblättern</dd>
                  <dt>Strg + Klick, Mausrad-Klick</dt>
                  <dd>Seite in neuem Tab öffnen</dd>
                  <dt>Strg + Mausrad</dt>
                  <dd>Schrift größer oder kleiner</dd>
                  <dt>Strg + / −, Strg + 0</dt>
                  <dd>Schriftgröße ändern, zurücksetzen</dd>
                  <dt>[[</dt>
                  <dd>Verweis auf eine andere Seite einfügen</dd>
                  <dt>@</dt>
                  <dd>Jemanden erwähnen</dd>
                </dl>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** "3,4 GB", "12 MB", "800 KB". */
export function sizeText(bytes: number): string {
  const units = ["Bytes", "KB", "MB", "GB", "TB"];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  const shown = i === 0 || n >= 10 ? Math.round(n).toString() : n.toFixed(1).replace(".", ",");
  return `${shown} ${units[i]}`;
}

/** Which entries the navigation on the left shows (for whoever only needs some of them). */
function NavSettings() {
  const [hidden, setHidden] = useState(navHidden);
  return (
    <section className="lib-card">
      <h2>Navigation</h2>
      <p>Welche Einträge links zu sehen sind. Bücherregal und Einstellungen bleiben immer; ohne Startseite startet Folio im Bücherregal.</p>
      <div className="nav-choices" role="group" aria-label="Navigation">
        {NAV_CHOICES.map(({ id, label }) => (
          <label key={id} className="switch-row">
            <input
              type="checkbox"
              checked={!hidden.has(id)}
              onChange={(e) => {
                setNavShown(id, e.target.checked);
                setHidden(navHidden());
              }}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </section>
  );
}

/** Which book of a backup to open as a copy (with a filter: an Akten-Regal holds hundreds). */
function BackupBookPicker({
  file,
  books,
  onPick,
  onCancel,
}: {
  file: string;
  books: { id: string; title: string }[];
  onPick(id: string): void;
  onCancel(): void;
}) {
  const [q, setQ] = useState("");
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = books.filter((b) => words.every((w) => `${b.title} ${b.id}`.toLowerCase().includes(w)));
  const overlay = useDialogOverlay(onCancel);
  return (
    <div {...overlay}>
      <div
        className="dialog backup-book-picker"
        role="dialog"
        aria-label="Buch aus der Sicherung öffnen"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
      >
        <h2>Buch aus der Sicherung öffnen</h2>
        <p className="dialog-hint">
          Aus „{file}“. Das Buch kommt als Kopie mit dem Stand der Sicherung neben das jetzige; es wird selbst nicht gesichert und lässt
          sich danach einfach löschen.
        </p>
        <input type="search" autoFocus placeholder="Buch oder Akte suchen …" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="backup-book-list">
          {shown.map((b) => (
            <li key={b.id}>
              <button type="button" onClick={() => onPick(b.id)}>
                <span>{b.title}</span>
                {b.id.includes("/") && <small>{b.id.slice(0, b.id.lastIndexOf("/"))}</small>}
              </button>
            </li>
          ))}
          {shown.length === 0 && (
            <li className="backup-book-none">{books.length ? "Nichts gefunden." : "In dieser Sicherung ist kein Buch."}</li>
          )}
        </ul>
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Abbrechen
          </button>
        </div>
      </div>
    </div>
  );
}
