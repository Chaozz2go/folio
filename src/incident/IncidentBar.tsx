import { useEffect, useRef, useState } from "react";
import { ArrowRight, BookOpenText, Clock, ListPlus, Megaphone, Paperclip, Plus, Search, Star, UserCheck, X } from "lucide-react";
import { appendTimeline, incidentChecklist, markRunbookChecked, readPage, saveFile, saveImage } from "../api/shelf";
import { listsFromHtml } from "./pasteList";
import type { Runbook } from "../api/types";
import { hrefFor, runbookTasks, runbooksFor } from "../runbook/runbook";
import { RunbookReview, type Verdict } from "../runbook/RunbookReview";
import { runbooksChanged } from "../runbook/useRunbooks";
import "../runbook/runbook.css";
import type { PageHeaderContext } from "../book/PaperEditor";
import { markdownDestination } from "../editor/BookImage";
import { serializeEditor } from "../editor/markdown";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import {
  KINDS,
  appendToSection,
  PHASES,
  PRIORITIES,
  PRIORITY_HINT,
  addMissingTasks,
  duration,
  insertTimelineEntries,
  phaseOf,
  readFields,
  stamp,
  statusMessage,
  timeToFix,
  timelineLine,
  writeField,
  type Kind,
  type Phase,
} from "./incident";
import "./incident.css";

export interface SystemEntry {
  name: string;
  /** Link to the runbook, relative to the systems page. */
  href: string | null;
}

interface Props {
  ctx: PageHeaderContext;
  pageId: string;
  bookId: string;
  /** The page title (number and title). */
  title: string;
  userName: string;
  /** Someone else edits the page: fields stay as they are, the timeline still works. */
  blockedBy?: string;
  /** No write access to the team folder: only look. */
  readOnly?: boolean;
  /** The systems of the book's "Vorgaben" (for choosing and runbooks). */
  systems?: SystemEntry[];
  /** Names to suggest for the roles. */
  people?: string[];
  onOpenRunbook?(href: string): void;
  /** Runbook pages of the shelf (`art: runbook`); those of the chosen systems show up here. */
  runbooks?: Runbook[];
  /** Opens a page (a runbook) by its id. */
  onOpenPage?(pageId: string): void;
  /** Starts a new runbook for a system that has none. */
  onCreateRunbook?(system: string): void;
  onError(message: string): void;
}

/** Pictures a timeline entry takes, and their file extension. */
const IMAGE_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** What the button for the next phase says and does. */
const NEXT: Record<Phase, { to: Phase; label: string } | null> = {
  untersuchen: { to: "beobachten", label: "Dienst wiederhergestellt" },
  beobachten: { to: "nachbereitung", label: "Nachbereitung starten" },
  nachbereitung: { to: "abgeschlossen", label: "Abschließen" },
  abgeschlossen: null,
};

const ROLES = [
  { key: "leitung", label: "Leitung", hint: "koordiniert und entscheidet" },
  { key: "technik", label: "Technik", hint: "sucht und behebt" },
  { key: "kommunikation", label: "Kommunikation", hint: "informiert Betroffene" },
] as const;

/** Phase, priority, roles and systems of an incident, and the quick timeline entry. */
export function IncidentBar({
  ctx,
  pageId,
  bookId,
  title,
  userName,
  blockedBy,
  readOnly = false,
  systems = [],
  people = [],
  onOpenRunbook,
  runbooks: allRunbooks = [],
  onOpenPage,
  onCreateRunbook,
  onError,
}: Props) {
  const f = readFields(ctx.frontMatter);
  const [roles, setRoles] = useState<Record<string, string>>({});
  const [systemsText, setSystemsText] = useState(f.systeme ?? "");
  const [entry, setEntry] = useState("");
  const [kind, setKind] = useState<Kind | null>(null);
  const [important, setImportant] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [review, setReview] = useState<Runbook[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [askRemove, setAskRemove] = useState<string | null>(null);
  const [storing, setStoring] = useState(0);
  const [shots, setShots] = useState<{ href: string; preview: string }[]>([]);
  /** Other files (a log, a pcap …): stored in the book's files, linked from the entry. */
  const [attached, setAttached] = useState<{ href: string; name: string }[]>([]);
  // Previews are freed when the incident closes.
  const shotsRef = useRef(shots);
  shotsRef.current = shots;
  useEffect(
    () => () => {
      for (const s of shotsRef.current) if (s.preview) URL.revokeObjectURL(s.preview);
    },
    [],
  );
  const [taken, setTaken] = useState<string | null>(null);
  const [, tick] = useState(0);
  useEffect(
    () => setRoles({ leitung: f.leitung ?? "", technik: f.technik ?? "", kommunikation: f.kommunikation ?? "" }),
    [f.leitung, f.technik, f.kommunikation],
  );
  useEffect(() => setSystemsText(f.systeme ?? ""), [f.systeme]);
  // "läuft seit …" stays current.
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);

  if (!f.nummer) return null;
  const canChange = !blockedBy && !readOnly;
  const phase = phaseOf(f.status);
  const prio = f.prioritaet || "P3";

  /** Changes fields; `note` also goes into the timeline. */
  const change = (fields: Record<string, string>, note?: string, noteKind: Kind | null = null) => {
    if (!canChange) return;
    if (note) insertTimelineEntries(ctx.editor, [timelineLine(userName, note, new Date(), noteKind)]);
    let fm = ctx.frontMatter;
    for (const [k, v] of Object.entries(fields)) fm = writeField(fm, k, v);
    ctx.setFrontMatter(fm);
  };

  const setPhase = (to: Phase) => {
    if (to === phase) return;
    const fields: Record<string, string> = { status: to };
    if (to !== "untersuchen" && !f.behoben) fields.behoben = stamp();
    if (to === "untersuchen" && f.behoben) fields.behoben = "";
    const note = phase === "untersuchen" && to === "beobachten" ? "Dienst wiederhergestellt" : `Phase: ${PHASES.find((p) => p.id === to)!.label}`;
    change(fields, note, "entscheidung");
    // Into the follow-up: did the runbooks work?
    const after = (p: Phase) => p === "nachbereitung" || p === "abgeschlossen";
    if (after(to) && !after(phase) && found.length > 0) setReview(found);
  };

  /** Copies the checklist of a runbook into "Maßnahmen" (what is there already is skipped). */
  const takeChecklist = async (r: Runbook) => {
    try {
      const tasks = runbookTasks(await readPage(r.pageId));
      if (tasks.length === 0) {
        setTaken(`Das Runbook „${r.title}“ hat keine Checkliste.`);
        return;
      }
      const added = addMissingTasks(ctx.editor, tasks);
      insertTimelineEntries(ctx.editor, [
        timelineLine(userName, `Checkliste aus Runbook [${r.title}](${hrefFor(pageId, r.pageId)}) übernommen (${added} ${added === 1 ? "Punkt" : "Punkte"})`, new Date(), "massnahme"),
      ]);
      setTaken(added ? `${added} ${added === 1 ? "Punkt" : "Punkte"} aus „${r.title}“ unter „Maßnahmen“ eingetragen.` : `Alle Punkte aus „${r.title}“ stehen schon unter „Maßnahmen“.`);
    } catch (e) {
      onError(`Checkliste nicht übernommen: ${errText(e)}`);
    }
  };

  const applyReview = async (verdicts: Record<string, Verdict>) => {
    const rbs = review ?? [];
    setReview(null);
    const lines: string[] = [];
    const fixes: string[] = [];
    for (const r of rbs) {
      const link = `[${r.title}](${hrefFor(pageId, r.pageId)})`;
      if (verdicts[r.pageId] === "ok") {
        try {
          await markRunbookChecked(r.pageId, f.nummer ?? "");
          lines.push(timelineLine(userName, `Runbook ${link} hat funktioniert (im Einsatz geprüft)`, new Date(), "beobachtung"));
        } catch (e) {
          onError(`„${r.title}“ nicht als geprüft vermerkt: ${errText(e)}`);
        }
      } else if (verdicts[r.pageId] === "fix") {
        fixes.push(`- [ ] Runbook ${link} korrigieren — ${userName}`);
        lines.push(timelineLine(userName, `Runbook ${link} braucht eine Korrektur`, new Date(), "beobachtung"));
      }
    }
    if (fixes.length) appendToSection(ctx.editor, "Folgeaufgaben", fixes);
    if (lines.length) insertTimelineEntries(ctx.editor, lines);
    runbooksChanged();
  };

  const setPriority = (p: string) => {
    if (p === prio) return;
    change({ prioritaet: p }, `Priorität: ${p}`, "entscheidung");
    // The checklist of the new priority: what is missing goes into "Maßnahmen".
    if (ctx.editable) {
      incidentChecklist(bookId, p).then(
        (tasks) => addMissingTasks(ctx.editor, tasks),
        () => {},
      );
    }
  };

  const commitRole = (key: string, value: string) => {
    if (value.trim() === (f[key] ?? "")) return;
    const label = ROLES.find((r) => r.key === key)!.label;
    change({ [key]: value }, `${label}: ${value.trim() || "–"}`);
  };

  const commitSystems = (value: string) => {
    const clean = value
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .join(", ");
    if (clean === (f.systeme ?? "")) return;
    setSystemsText(clean);
    change({ systeme: clean });
  };

  /**
   * Files pasted, dropped or chosen for the entry, stored in the book right away: pictures as
   * screenshots, anything else (logs, pcaps, ZIPs …) in its files.
   */
  const addFiles = async (files: File[]) => {
    for (const file of files) {
      setStoring((n) => n + 1);
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const ext = IMAGE_EXT[file.type];
        if (ext) {
          const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
          const name = `screenshot-${stamp}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
          const href = await saveImage(bookId, name, bytes);
          const preview = typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : "";
          setShots((old) => [...old, { href, preview }]);
        } else {
          const name = file.name || "Datei";
          const href = await saveFile(bookId, name, bytes);
          setAttached((old) => [...old, { href, name: href.split("/").pop() || name }]);
        }
      } catch (e) {
        onError(`„${file.name || "Datei"}“ nicht gespeichert: ${errText(e)}`);
      } finally {
        setStoring((n) => n - 1);
      }
    }
    return files.length > 0;
  };

  const addEntry = async () => {
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    // The text, then each screenshot on a line of its own (inside the same entry).
    const text = [
      entry.trim(),
      ...shots.map((s) => `![Screenshot ${time}](${markdownDestination(s.href)})`),
      ...attached.map((f) => `[📎 ${f.name.replace(/([[\]\\])/g, "\\$1")}](${markdownDestination(f.href)})`),
    ]
      .filter(Boolean)
      .join("\n");
    // A picture still being stored would land in the next entry.
    if (!text || sending || storing > 0) return;
    const done = () => {
      setEntry("");
      setImportant(false);
      for (const s of shots) if (s.preview) URL.revokeObjectURL(s.preview);
      setShots([]);
      setAttached([]);
    };
    if (ctx.editable) {
      try {
        if (!insertTimelineEntries(ctx.editor, [timelineLine(userName, text, now, kind, important)])) {
          throw new Error("Der Editor konnte den Eintrag nicht übernehmen.");
        }
        done();
      } catch (e) {
        onError(`Eintrag nicht gespeichert: ${errText(e)}`);
      }
      return;
    }
    // Reading (or someone else edits): straight into the file; an open editor elsewhere takes it over.
    setSending(true);
    try {
      await appendTimeline(pageId, text, kind, important);
      done();
      await ctx.reload();
    } catch (e) {
      onError(`Eintrag nicht gespeichert: ${errText(e)}`);
    } finally {
      setSending(false);
    }
  };

  const fix = timeToFix(f);
  const chosen = (f.systeme ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const chosenNames = (f.systeme ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const { found: bySystem, missing: notFound } = runbooksFor(allRunbooks, chosenNames);
  // Runbooks picked from the list (by title), besides those of the chosen systems.
  // Titles separated by " | " (a title may have a comma).
  const picked = (f.runbooks ?? "").split("|").map((t) => t.trim()).filter(Boolean);
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const pickedFound = allRunbooks.filter((r) => picked.some((t) => same(t, r.title)) && !bySystem.includes(r));
  const pickedGone = picked.filter((t) => !allRunbooks.some((r) => same(r.title, t)));
  const found = [...bySystem, ...pickedFound];
  const pickable = allRunbooks.filter((r) => !found.includes(r));
  const setPicked = (titles: string[], note?: string) => change({ runbooks: titles.join(" | ") }, note);
  // Older books link runbooks from "Vorgaben / Systeme": still offered for systems without a runbook page.
  const runbooks = systems.filter((s) => s.href && chosen.includes(s.name.toLowerCase()) && notFound.some((m) => m.toLowerCase() === s.name.toLowerCase()));
  const missing = notFound.filter((m) => !runbooks.some((s) => s.name.toLowerCase() === m.toLowerCase()));
  const next = NEXT[phase];
  const plainTitle = title.startsWith(f.nummer) ? title.slice(f.nummer.length).trim() : title;

  return (
    <div className={`incident-bar phase-${phase}`} contentEditable={false}>
      <div className="incident-fields">
        <span className="incident-number">{f.nummer}</span>
        <label className={`incident-pill phase-pill-${phase}`} title={PHASES.find((p) => p.id === phase)!.hint}>
          <span className="sr-only">Phase</span>
          <select aria-label="Phase" value={phase} disabled={!canChange} onChange={(e) => setPhase(e.target.value as Phase)}>
            {PHASES.map((p) => (
              <option key={p.id} value={p.id} title={p.hint}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className={`incident-pill prio-${prio}`} title={PRIORITY_HINT[prio] ?? ""}>
          <span className="sr-only">Priorität</span>
          <select aria-label="Priorität" value={prio} disabled={!canChange} onChange={(e) => setPriority(e.target.value)}>
            {PRIORITIES.map((p) => (
              <option key={p} value={p} title={PRIORITY_HINT[p]}>
                {p}
              </option>
            ))}
          </select>
        </label>
        {fix !== null && (
          <span className="incident-time" title={`Beginn ${f.beginn}${f.behoben ? `, behoben ${f.behoben}` : ""}`}>
            <Clock size={14} />
            {f.behoben ? `behoben nach ${duration(fix)}` : `läuft seit ${duration(fix)}`}
          </span>
        )}
        <span className="incident-spacer" />
        <button type="button" className="incident-btn" onClick={() => setMessage(statusMessage(f, plainTitle, serializeEditor(ctx.editor)))}>
          <Megaphone size={15} />
          Statusmeldung
        </button>
        {next && canChange && (
          <button type="button" className="incident-btn primary" onClick={() => setPhase(next.to)}>
            <ArrowRight size={15} />
            {next.label}
          </button>
        )}
      </div>

      <div className="incident-roles">
        {ROLES.map((r) => (
          <label key={r.key} className="incident-field" title={r.hint}>
            <span>{r.label}</span>
            <input
              list={`people-${bookId}`}
              value={roles[r.key] ?? ""}
              disabled={!canChange}
              placeholder="–"
              onChange={(e) => setRoles((old) => ({ ...old, [r.key]: e.target.value }))}
              onBlur={() => commitRole(r.key, roles[r.key] ?? "")}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            />
          </label>
        ))}
        <datalist id={`people-${bookId}`}>
          {people.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        {canChange && f.leitung !== userName && (
          <button type="button" className="incident-btn" onClick={() => change({ leitung: userName }, "Leitung übernommen")}>
            <UserCheck size={15} />
            Ich übernehme
          </button>
        )}
      </div>

      <div className="incident-systems">
        <label className="incident-field wide">
          <span>Systeme</span>
          <input
            list={`systems-${bookId}`}
            value={systemsText}
            disabled={!canChange}
            placeholder="z. B. Exchange, VPN"
            onChange={(e) => setSystemsText(e.target.value)}
            onBlur={() => commitSystems(systemsText)}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
          <datalist id={`systems-${bookId}`}>
            {systems
              .filter((s) => !chosen.includes(s.name.toLowerCase()))
              .map((s) => (
                <option key={s.name} value={[...(f.systeme ? [f.systeme] : []), s.name].join(", ")}>
                  {s.name}
                </option>
              ))}
          </datalist>
        </label>
        {found.map((r) => (
          <span key={r.pageId} className="incident-runbook-group">
            <button type="button" className="incident-runbook" title={`Runbook „${r.title}“ öffnen`} onClick={() => onOpenPage?.(r.pageId)}>
              <BookOpenText size={14} />
              Runbook {r.title}
            </button>
            {pickedFound.includes(r) && canChange && (
              <button
                type="button"
                className="incident-runbook-remove"
                aria-label={`Runbook „${r.title}“ entfernen`}
                title="Vom Incident lösen"
                onClick={() => setAskRemove(r.title)}
              >
                <X size={13} />
              </button>
            )}
            <button
              type="button"
              className="incident-runbook-take"
              disabled={!canChange || !ctx.editable}
              title={ctx.editable ? "Die Checkboxen des Runbooks unter „Maßnahmen“ eintragen" : "Zum Übernehmen den Incident bearbeiten (Strg+E)"}
              onClick={() => void takeChecklist(r)}
            >
              <ListPlus size={14} />
              Checkliste übernehmen
            </button>
          </span>
        ))}
        {pickedGone.map((t) => (
          <span key={`gone-${t}`} className="incident-runbook-missing">
            Runbook „{t}“ gibt es nicht mehr
            {canChange && (
              <button type="button" aria-label={`Runbook „${t}“ entfernen`} onClick={() => setAskRemove(t)}>
                <X size={13} />
              </button>
            )}
          </span>
        ))}
        {canChange && pickable.length > 0 && (
          <span className="incident-runbook-pick">
            <button type="button" className="incident-runbook-choose" onClick={() => setPicking((v) => !v)} aria-expanded={picking}>
              <Plus size={14} />
              Runbook wählen…
            </button>
            {picking && (
              <RunbookPicker
                runbooks={pickable}
                onPick={(r) => {
                  setPicking(false);
                  setPicked([...picked, r.title], `Runbook gewählt: ${r.title}`);
                }}
                onClose={() => setPicking(false)}
              />
            )}
          </span>
        )}
        {missing.map((m) => (
          <span key={m} className="incident-runbook-missing">
            Kein Runbook für {m}
            {onCreateRunbook && !readOnly && (
              <button type="button" onClick={() => onCreateRunbook(m)}>
                anlegen
              </button>
            )}
          </span>
        ))}
        {runbooks.map((s) => (
          <button
            key={s.name}
            type="button"
            className="incident-runbook"
            title={`Anleitung für ${s.name} öffnen`}
            onClick={() => onOpenRunbook?.(s.href!)}
          >
            <BookOpenText size={14} />
            Runbook {s.name}
          </button>
        ))}
      </div>

      {askRemove && (
        <ConfirmDialog
          label="Runbook entfernen"
          message={`„${askRemove}“ von diesem Incident lösen?`}
          detail="Das Runbook selbst bleibt; es steht nur nicht mehr bei diesem Incident."
          confirmLabel="Entfernen"
          danger
          onCancel={() => setAskRemove(null)}
          onConfirm={() => {
            const title = askRemove;
            setAskRemove(null);
            setPicked(picked.filter((t) => !same(t, title)), `Runbook entfernt: ${title}`);
          }}
        />
      )}
      {taken && (
        <p className="incident-note" role="status">
          {taken}
          <button type="button" aria-label="Hinweis schließen" onClick={() => setTaken(null)}>
            ×
          </button>
        </p>
      )}
      {blockedBy && <p className="incident-blocked">{blockedBy} bearbeitet den Incident; Einträge in die Zeitlinie gehen trotzdem.</p>}
      {!readOnly && (
        <div className="incident-entry">
          <div className="incident-kinds" role="radiogroup" aria-label="Art des Eintrags">
            {KINDS.map((k) => (
              <button
                key={k.id}
                type="button"
                role="radio"
                aria-checked={kind === k.id}
                className={`kind-${k.id}${kind === k.id ? " chosen" : ""}`}
                onClick={() => setKind(kind === k.id ? null : k.id)}
              >
                <span className="kind-dot" />
                {k.label}
              </button>
            ))}
          </div>
          <div className="incident-entry-row">
            <button
              type="button"
              className={`incident-star${important ? " on" : ""}`}
              aria-pressed={important}
              aria-label="Als wichtig markieren"
              title="Als wichtig markieren"
              onClick={() => setImportant((v) => !v)}
            >
              <Star size={15} />
            </button>
            <textarea
              aria-label="Neuer Eintrag in der Zeitlinie"
              placeholder="Was ist passiert, was wurde getan? Enter trägt es mit Uhrzeit und Namen ein, Umschalt+Enter macht eine neue Zeile, Strg+V fügt einen Screenshot an, Dateien (Logs, pcap …) per Büroklammer oder hineinziehen."
              rows={Math.min(10, Math.max(2, entry.split("\n").length))}
              value={entry}
              onChange={(e) => setEntry(e.target.value)}
              onPaste={(e) => {
                // A list from a web page, Teams or a mail: its points come along.
                const list = listsFromHtml(e.clipboardData?.getData("text/html") ?? "");
                if (list) {
                  e.preventDefault();
                  const box = e.currentTarget;
                  const from = box.selectionStart ?? entry.length;
                  const to = box.selectionEnd ?? from;
                  const before = entry.slice(0, from);
                  setEntry(`${before}${before && !before.endsWith("\n") ? "\n" : ""}${list}${entry.slice(to)}`);
                  return;
                }
                // Excel and Word put text and a picture of it on the clipboard: the text wins.
                if (e.clipboardData?.getData("text/plain")) return;
                const files = Array.from(e.clipboardData?.files ?? []);
                if (files.length > 0) {
                  e.preventDefault();
                  void addFiles(files);
                }
              }}
              onDragOver={(e) => {
                if (Array.from(e.dataTransfer?.types ?? []).includes("Files")) e.preventDefault();
              }}
              onDrop={(e) => {
                const files = Array.from(e.dataTransfer?.files ?? []);
                if (files.length > 0) {
                  e.preventDefault();
                  void addFiles(files);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void addEntry();
                }
              }}
            />
            <label className="incident-btn incident-attach" title="Datei oder Screenshot anhängen (Log, pcap, Bild …)">
              <Paperclip size={15} />
              <span className="sr-only">Datei oder Screenshot anhängen</span>
              <input
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  void addFiles(files);
                }}
              />
            </label>
            <button type="button" className="incident-btn" disabled={(!entry.trim() && shots.length === 0 && attached.length === 0) || sending || storing > 0} onClick={() => void addEntry()}>
              <Plus size={15} />
              Eintragen
            </button>
          </div>
          {attached.length > 0 && (
            <div className="incident-files">
              {attached.map((f) => (
                <span key={f.href} className="incident-file">
                  <Paperclip size={12} aria-hidden />
                  <span>{f.name}</span>
                  <button type="button" aria-label={`${f.name} entfernen`} onClick={() => setAttached((old) => old.filter((x) => x !== f))}>
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          {shots.length > 0 && (
            <div className="incident-shots">
              {shots.map((shot, i) => (
                <span key={shot.href} className="incident-shot">
                  <img src={shot.preview || undefined} alt={`Screenshot ${i + 1}`} />
                  <button
                    type="button"
                    aria-label="Screenshot entfernen"
                    onClick={() => {
                      if (shot.preview) URL.revokeObjectURL(shot.preview);
                      setShots((old) => old.filter((x) => x !== shot));
                    }}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {review && <RunbookReview runbooks={review} onSkip={() => setReview(null)} onDone={(v) => void applyReview(v)} />}
      {message !== null && (
        <StatusMessageDialog
          text={message}
          canLog={canChange}
          onLog={() => {
            change({}, "Statusmeldung verschickt", "kommunikation");
            setMessage(null);
          }}
          onClose={() => setMessage(null)}
        />
      )}
    </div>
  );
}

function StatusMessageDialog({ text, canLog, onLog, onClose }: { text: string; canLog: boolean; onLog(): void; onClose(): void }) {
  const [value, setValue] = useState(text);
  const [copied, setCopied] = useState(false);
  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog incident-dialog"
        role="dialog"
        aria-label="Statusmeldung"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <h2>Statusmeldung</h2>
        <p className="dialog-hint">Zum Kopieren in eine Mail oder in Teams. Du kannst den Text vorher anpassen.</p>
        <textarea className="incident-message" aria-label="Text der Statusmeldung" value={value} rows={9} onChange={(e) => setValue(e.target.value)} />
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Schließen
          </button>
          {canLog && (
            <button type="button" onClick={onLog} title="Vermerkt in der Zeitlinie, dass eine Statusmeldung rausging">
              In Zeitlinie vermerken
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(value).then(
                () => setCopied(true),
                () => setCopied(false),
              );
            }}
          >
            {copied ? "Kopiert" : "Kopieren"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A searchable list of all runbooks (title, systems, owner) to pick one for the incident. */
function RunbookPicker({ runbooks, onPick, onClose }: { runbooks: Runbook[]; onPick(r: Runbook): void; onClose(): void }) {
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  // A click elsewhere closes the list.
  useEffect(() => {
    const away = (e: Event) => {
      // (the button that opened it toggles it itself)
      const t = e.target as Element | null;
      if (!box.current?.contains(t) && !t?.closest?.(".incident-runbook-pick")) onClose();
    };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [onClose]);
  const needle = q.trim().toLowerCase();
  const shown = runbooks
    .filter((r) => !needle || [r.title, r.owner, ...r.systems].some((x) => x.toLowerCase().includes(needle)))
    .sort((a, b) => a.title.localeCompare(b.title, "de"));
  return (
    <div ref={box} className="runbook-picker" role="dialog" aria-label="Runbook wählen" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <label className="runbook-picker-search">
        <Search size={14} />
        <input
          type="search"
          autoFocus
          aria-label="Runbook suchen"
          placeholder="Titel, System, Verantwortlich …"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && needle && shown.length > 0) onPick(shown[0]);
          }}
        />
      </label>
      <ul role="listbox" aria-label="Runbooks">
        {shown.map((r) => (
          <li key={r.pageId} role="option" aria-selected={false} onClick={() => onPick(r)}>
            <span className="runbook-picker-title">{r.title}</span>
            <span className="runbook-picker-meta">
              {[r.systems.join(", "), r.owner].filter(Boolean).join(" · ")}
            </span>
          </li>
        ))}
        {shown.length === 0 && <li className="runbook-picker-none">Kein Runbook gefunden</li>}
      </ul>
    </div>
  );
}
