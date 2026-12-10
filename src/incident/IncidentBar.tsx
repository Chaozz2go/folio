import { useEffect, useRef, useState } from "react";
import { ArrowRight, BookOpenText, Clock, ListPlus, Megaphone, Plus, Search, UserCheck, X } from "lucide-react";
import { appendTimeline, incidentChecklist, markRunbookChecked, readPage, writePage } from "../api/shelf";
import { EntryComposer } from "./EntryComposer";
import type { Runbook } from "../api/types";
import { hrefFor, runbookTasks, runbooksFor } from "../runbook/runbook";
import { automaticValues, fill } from "../templates/placeholders";
import { RunbookReview, type Verdict } from "../runbook/RunbookReview";
import { runbooksChanged } from "../runbook/useRunbooks";
import "../runbook/runbook.css";
import type { PageHeaderContext } from "../book/PaperEditor";
import { serializeEditor } from "../editor/markdown";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import {
  KINDS,
  appendToSection,
  PHASES,
  PRIORITIES,
  PRIORITY_HINT,
  addMissingTasks,
  addMissingTasksToMarkdown,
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
import { useDialogOverlay } from "../ui/useDialogOverlay";

export interface SystemEntry {
  name: string;
  /** Link to the runbook, relative to the systems page. */
  href: string | null;
}

interface Props {
  ctx: PageHeaderContext;
  pageId: string;
  /** The shelf's folder (a begun entry is kept per shelf and incident). */
  shelf?: string;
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
  shelf = "",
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
  const [message, setMessage] = useState<string | null>(null);
  const [review, setReview] = useState<Runbook[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [askRemove, setAskRemove] = useState<string | null>(null);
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
    const note =
      phase === "untersuchen" && to === "beobachten" ? "Dienst wiederhergestellt" : `Phase: ${PHASES.find((p) => p.id === to)!.label}`;
    change(fields, note, "entscheidung");
    // Into the follow-up: did the runbooks work?
    const after = (p: Phase) => p === "nachbereitung" || p === "abgeschlossen";
    if (after(to) && !after(phase) && found.length > 0) setReview(found);
  };

  /** Copies the checklist of a runbook into "Maßnahmen" (what is there already is skipped). */
  const takeChecklist = async (r: Runbook) => {
    try {
      // Placeholders in the runbook ({{System}}, {{Incident}}, {{Datum}} …) take this incident's values.
      const tasks = runbookTasks(
        fill(await readPage(r.pageId), {
          ...automaticValues(userName, title),
          system: f.systeme ?? "",
          systeme: f.systeme ?? "",
          incident: f.nummer ?? "",
        }),
      );
      if (tasks.length === 0) {
        setTaken(`Das Runbook „${r.title}“ hat keine Checkliste.`);
        return;
      }
      const note = (n: number) =>
        `Checkliste aus Runbook [${r.title}](${hrefFor(pageId, r.pageId)}) übernommen (${n} ${n === 1 ? "Punkt" : "Punkte"})`;
      let added: number;
      if (ctx.editable) {
        added = addMissingTasks(ctx.editor, tasks);
        insertTimelineEntries(ctx.editor, [timelineLine(userName, note(added), new Date(), "massnahme")]);
      } else {
        // Reading: straight into the file (as entries from the composer), then the page loads again.
        const result = addMissingTasksToMarkdown(await readPage(pageId), tasks);
        added = result.added;
        if (added > 0) await writePage(pageId, result.md);
        await appendTimeline(pageId, note(added), "massnahme", false, new Date());
        await ctx.reload();
      }
      setTaken(
        added
          ? `${added} ${added === 1 ? "Punkt" : "Punkte"} aus „${r.title}“ unter „Maßnahmen“ eingetragen.`
          : `Alle Punkte aus „${r.title}“ stehen schon unter „Maßnahmen“.`,
      );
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

  /** An entry from the composer: into the open editor, or straight into the file. */
  const submitEntry = async (text: string, kind: string | null, important: boolean, now: Date) => {
    if (ctx.editable) {
      if (!insertTimelineEntries(ctx.editor, [timelineLine(userName, text, now, kind as Kind | null, important)])) {
        throw new Error("Der Editor konnte den Eintrag nicht übernehmen.");
      }
      return;
    }
    // Reading (or someone else edits): straight into the file; an open editor elsewhere takes it over.
    await appendTimeline(pageId, text, kind as Kind | null, important, now);
    await ctx.reload();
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
  const picked = (f.runbooks ?? "")
    .split("|")
    .map((t) => t.trim())
    .filter(Boolean);
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const pickedFound = allRunbooks.filter((r) => picked.some((t) => same(t, r.title)) && !bySystem.includes(r));
  const pickedGone = picked.filter((t) => !allRunbooks.some((r) => same(r.title, t)));
  const found = [...bySystem, ...pickedFound];
  const pickable = allRunbooks.filter((r) => !found.includes(r));
  const setPicked = (titles: string[], note?: string) => change({ runbooks: titles.join(" | ") }, note);
  // Older books link runbooks from "Vorgaben / Systeme": still offered for systems without a runbook page.
  const runbooks = systems.filter(
    (s) => s.href && chosen.includes(s.name.toLowerCase()) && notFound.some((m) => m.toLowerCase() === s.name.toLowerCase()),
  );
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
        <button
          type="button"
          className="incident-btn"
          onClick={() => setMessage(statusMessage(f, plainTitle, serializeEditor(ctx.editor)))}
        >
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
              disabled={!canChange}
              title="Die Checkboxen des Runbooks unter „Maßnahmen“ eintragen"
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
            setPicked(
              picked.filter((t) => !same(t, title)),
              `Runbook entfernt: ${title}`,
            );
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
        <EntryComposer
          bookId={bookId}
          draftKey={`${shelf}|incident:${pageId}`}
          kinds={KINDS}
          withImportant
          submit={submitEntry}
          onError={onError}
        />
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
  const overlay = useDialogOverlay(onClose);
  return (
    <div {...overlay}>
      <div
        className="dialog incident-dialog"
        role="dialog"
        aria-label="Statusmeldung"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <h2>Statusmeldung</h2>
        <p className="dialog-hint">Zum Kopieren in eine Mail oder in Teams. Du kannst den Text vorher anpassen.</p>
        <textarea
          className="incident-message"
          aria-label="Text der Statusmeldung"
          value={value}
          rows={9}
          onChange={(e) => setValue(e.target.value)}
        />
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
            <span className="runbook-picker-meta">{[r.systems.join(", "), r.owner].filter(Boolean).join(" · ")}</span>
          </li>
        ))}
        {shown.length === 0 && <li className="runbook-picker-none">Kein Runbook gefunden</li>}
      </ul>
    </div>
  );
}
