import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Archive, FileText, FolderOpen, Layers, Lightbulb, Monitor, Moon, Settings, Sun, Trash2 } from "lucide-react";
import { deleteTemplate, listTemplates, readTemplate } from "../api/shelf";
import { splitFrontMatter } from "../editor/markdown";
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

/** The saved page templates: look at one, delete it. New ones come from a page's menu. */
export function TemplatesPage({ onError }: { onError(message: string): void }) {
  const [names, setNames] = useState<string[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  const load = useCallback(() => {
    listTemplates().then(
      (list) => {
        setNames(list);
        setChosen((c) => (c && list.includes(c) ? c : (list[0] ?? null)));
      },
      (e) => onError(errText(e)),
    );
  }, [onError]);
  useEffect(load, [load]);

  useEffect(() => {
    if (!chosen) return setText(null);
    let cancelled = false;
    readTemplate(chosen).then(
      (t) => !cancelled && setText(splitFrontMatter(t.replace(/\r\n/g, "\n")).body),
      (e) => !cancelled && onError(errText(e)),
    );
    return () => {
      cancelled = true;
    };
  }, [chosen, onError]);

  return (
    <div className="lib-page">
      <LibraryHeader
        icon={<Layers size={30} strokeWidth={1.4} />}
        title="Vorlagen"
        subtitle="Seitenvorlagen für neue Seiten. Speichern: im Buch über das Menü einer Seite."
      />
      {names && names.length === 0 && (
        <div className="lib-empty">
          <Layers size={28} strokeWidth={1.3} />
          <p>Noch keine Vorlagen. Öffne eine Seite, die du öfter brauchst, und wähle im Seitenmenü „Als Vorlage speichern…“.</p>
        </div>
      )}
      {names && names.length > 0 && (
        <div className="templates">
          <ul className="template-list">
            {names.map((n) => (
              <li key={n} className={n === chosen ? "on" : ""}>
                <button type="button" onClick={() => setChosen(n)}>
                  <FileText size={16} strokeWidth={1.6} />
                  <span>{n}</span>
                </button>
                <button type="button" className="icon-btn" aria-label={`Vorlage ${n} löschen`} onClick={() => setConfirm(n)}>
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
          <pre className="template-preview">{text ?? ""}</pre>
        </div>
      )}
      {confirm && (
        <ConfirmDialog
          label="Vorlage löschen"
          message={`Vorlage „${confirm}“ löschen?`}
          confirmLabel="Löschen"
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const n = confirm;
            setConfirm(null);
            deleteTemplate(n).then(load, (e) => onError(errText(e)));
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
  return (
    <div className="lib-page">
      <LibraryHeader
        icon={<Archive size={30} strokeWidth={1.4} />}
        title="Backups"
        subtitle="Folio sichert dein Bücherregal einmal täglich als ZIP. Die letzten 14 Sicherungen bleiben erhalten."
      />
      <div className="lib-cards">
        <section className="lib-card">
          <h2>Jetzt sichern</h2>
          <p>Legt sofort eine neue Sicherung neben deinem Bücherregal an.</p>
          <button type="button" className="btn-primary" disabled={backingUp} onClick={onBackup}>
            <Archive size={16} />
            {backingUp ? "Sichere…" : "Jetzt sichern"}
          </button>
        </section>
        <section className="lib-card">
          <h2>Sicherungen ansehen</h2>
          <p>Öffnet den Ordner mit allen Sicherungen. Zum Wiederherstellen eine ZIP-Datei entpacken.</p>
          <button type="button" onClick={onOpenBackups}>
            <FolderOpen size={16} />
            Sicherungen öffnen
          </button>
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
  const inTeam = useApp().team?.area === "team";
  return (
    <div className="lib-page">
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
