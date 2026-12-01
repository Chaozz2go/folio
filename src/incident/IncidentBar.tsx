import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Plus } from "lucide-react";
import { appendTimeline } from "../api/shelf";
import type { PageHeaderContext } from "../book/PaperEditor";
import {
  PRIORITIES,
  PRIORITY_HINT,
  STATUSES,
  insertTimelineEntries,
  isOpen,
  readFields,
  showStamp,
  stamp,
  timelineLine,
  writeField,
} from "./incident";
import "./incident.css";

interface Props {
  ctx: PageHeaderContext;
  pageId: string;
  userName: string;
  /** Someone else edits the page: fields stay as they are, the timeline still works. */
  blockedBy?: string;
  /** No write access to the team folder: only look. */
  readOnly?: boolean;
  onError(message: string): void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Status, priority, owner and systems of an incident, and the quick timeline entry. */
export function IncidentBar({ ctx, pageId, userName, blockedBy, readOnly = false, onError }: Props) {
  const f = readFields(ctx.frontMatter);
  const [owner, setOwner] = useState(f.verantwortlich ?? "");
  const [systems, setSystems] = useState(f.systeme ?? "");
  const [entry, setEntry] = useState("");
  const [sending, setSending] = useState(false);
  useEffect(() => setOwner(f.verantwortlich ?? ""), [f.verantwortlich]);
  useEffect(() => setSystems(f.systeme ?? ""), [f.systeme]);

  if (!f.nummer) return null;
  const canChange = !blockedBy && !readOnly;

  /** Changes fields; `note` also goes into the timeline. */
  const change = (fields: Record<string, string>, note?: string) => {
    if (!canChange) return;
    if (note) insertTimelineEntries(ctx.editor, [timelineLine(userName, note)]);
    let fm = ctx.frontMatter;
    for (const [k, v] of Object.entries(fields)) fm = writeField(fm, k, v);
    ctx.setFrontMatter(fm);
  };

  const setStatus = (status: string) => {
    if (status === f.status) return;
    const fields: Record<string, string> = { status };
    if (!isOpen(status) && !f.ende) fields.ende = stamp();
    if (isOpen(status) && f.ende) fields.ende = "";
    change(fields, `Status: ${status}`);
  };

  const commitText = (key: "verantwortlich" | "systeme", value: string) => {
    if (value.trim() === (f[key] ?? "")) return;
    change({ [key]: value }, key === "verantwortlich" ? `Verantwortlich: ${value.trim() || "–"}` : undefined);
  };

  const addEntry = async () => {
    const text = entry.trim();
    if (!text || sending) return;
    if (ctx.editable) {
      insertTimelineEntries(ctx.editor, [timelineLine(userName, text)]);
      setEntry("");
      return;
    }
    // Reading (or someone else edits): straight into the file; an open editor elsewhere takes it over.
    setSending(true);
    try {
      await appendTimeline(pageId, text);
      setEntry("");
      await ctx.reload();
    } catch (e) {
      onError(`Eintrag nicht gespeichert: ${errText(e)}`);
    } finally {
      setSending(false);
    }
  };

  const status = f.status || "offen";
  return (
    <div className="incident-bar" contentEditable={false}>
      <div className="incident-fields">
        <span className="incident-number">{f.nummer}</span>
        <label className={`incident-pill status-${status.replace(/\s+/g, "-")}`}>
          <span className="sr-only">Status</span>
          <select aria-label="Status" value={status} disabled={!canChange} onChange={(e) => setStatus(e.target.value)}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className={`incident-pill prio-${f.prioritaet || "P3"}`} title={PRIORITY_HINT[f.prioritaet] ?? ""}>
          <span className="sr-only">Priorität</span>
          <select
            aria-label="Priorität"
            value={f.prioritaet || "P3"}
            disabled={!canChange}
            onChange={(e) => change({ prioritaet: e.target.value }, `Priorität: ${e.target.value}`)}
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p} title={PRIORITY_HINT[p]}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <label className="incident-field">
          <span>Verantwortlich</span>
          <input
            value={owner}
            disabled={!canChange}
            placeholder="niemand"
            onChange={(e) => setOwner(e.target.value)}
            onBlur={() => commitText("verantwortlich", owner)}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
        </label>
        <label className="incident-field wide">
          <span>Betroffene Systeme</span>
          <input
            value={systems}
            disabled={!canChange}
            placeholder="z. B. Exchange, VPN"
            onChange={(e) => setSystems(e.target.value)}
            onBlur={() => commitText("systeme", systems)}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
        </label>
        <span className="incident-time" title="Beginn – Ende">
          <Clock size={14} />
          {showStamp(f.beginn || "?")}
          {f.ende ? ` – ${showStamp(f.ende)}` : " – läuft"}
        </span>
        {isOpen(status) && canChange && (
          <button type="button" className="incident-solve" onClick={() => setStatus("gelöst")}>
            <CheckCircle2 size={15} />
            Gelöst
          </button>
        )}
      </div>
      {blockedBy && <p className="incident-blocked">{blockedBy} bearbeitet den Incident; Einträge in die Zeitlinie gehen trotzdem.</p>}
      {!readOnly && <div className="incident-entry">
        <input
          aria-label="Neuer Eintrag in der Zeitlinie"
          placeholder="Was ist passiert, was wurde getan? Enter trägt es mit Uhrzeit und Namen in die Zeitlinie ein."
          value={entry}
          onChange={(e) => setEntry(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void addEntry();
            }
          }}
        />
        <button type="button" disabled={!entry.trim() || sending} onClick={() => void addEntry()}>
          <Plus size={15} />
          Eintragen
        </button>
      </div>}
    </div>
  );
}
