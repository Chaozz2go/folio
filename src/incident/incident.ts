import { keepLineAsText } from "../editor/lineStarts";
import type { Editor, JSONContent } from "@tiptap/core";
import { parseMarkdown } from "../editor/markdown";

/** The phases of an incident, in order. */
export const PHASES = [
  { id: "untersuchen", label: "Untersuchen", hint: "Die Störung läuft, es wird gesucht und behoben." },
  { id: "beobachten", label: "Beobachten", hint: "Der Dienst läuft wieder; es wird beobachtet, ob es hält." },
  { id: "nachbereitung", label: "Nachbereitung", hint: "Ursache, Lessons Learned und Folgeaufgaben klären." },
  { id: "abgeschlossen", label: "Abgeschlossen", hint: "Alles erledigt." },
] as const;
export type Phase = (typeof PHASES)[number]["id"];

export const PRIORITIES = ["P1", "P2", "P3", "P4"] as const;
export const PRIORITY_HINT: Record<string, string> = {
  P1: "Kritisch – viele betroffen, sofort",
  P2: "Hoch – wichtiger Dienst gestört",
  P3: "Mittel – eingeschränkt, Umgehung möglich",
  P4: "Niedrig – kleine Störung",
};
/** How often a status message is due, by priority (minutes). */
export const UPDATE_EVERY: Record<string, number> = { P1: 30, P2: 60 };

/** Kinds of timeline entries. */
export const KINDS = [
  { id: "beobachtung", label: "Beobachtung" },
  { id: "massnahme", label: "Maßnahme" },
  { id: "entscheidung", label: "Entscheidung" },
  { id: "kommunikation", label: "Kommunikation" },
] as const;
export type Kind = (typeof KINDS)[number]["id"];
/** The kinds of a server logbook's entries (see ../logbook). */
export const LOG_KINDS = [
  { id: "wartung", label: "Wartung" },
  { id: "aenderung", label: "Änderung" },
  { id: "stoerung", label: "Störung" },
  { id: "notiz", label: "Notiz" },
] as const;
export type LogKind = (typeof LOG_KINDS)[number]["id"];
const ALL_KINDS: readonly { id: Kind | LogKind; label: string }[] = [...KINDS, ...LOG_KINDS];
/** The heading of a server page's entries. */
export const LOGBOOK = "Logbuch";
export const IMPORTANT = "wichtig";
export const HIDDEN = "ausgeblendet";

export const TIMELINE = "Zeitlinie";

/**
 * The phase of a status; older books used "offen", "in Bearbeitung", "gelöst", "geschlossen",
 * and until 0.11 "behoben" (now part of "beobachten").
 */
export function phaseOf(status: string | undefined): Phase {
  switch ((status ?? "").trim().toLowerCase()) {
    case "behoben":
    case "gelöst":
    case "beobachten":
      return "beobachten";
    case "nachbereitung":
      return "nachbereitung";
    case "abgeschlossen":
    case "geschlossen":
      return "abgeschlossen";
    default:
      return "untersuchen";
  }
}
export const phaseLabel = (status: string | undefined) => PHASES.find((p) => p.id === phaseOf(status))!.label;
/** The disturbance is not fixed yet. */
export const isOpen = (status: string | undefined) => phaseOf(status) === "untersuchen";

/** The `key: value` lines of a front matter block (`---\n…\n---\n`). */
export function readFields(frontMatter: string): Record<string, string> {
  const out: Record<string, string> = {};
  const inner = frontMatter
    .replace(/^\uFEFF/, "")
    .replace(/^---\n/, "")
    .replace(/\n---\n?$/, "");
  for (const line of inner.split("\n")) {
    const i = line.indexOf(":");
    if (i <= 0) continue;
    out[line.slice(0, i).trim()] = line
      .slice(i + 1)
      .trim()
      .replace(/^"(.*)"$/, "$1");
  }
  // Older incidents: one person "verantwortlich", the end "ende".
  if (!out.leitung && out.verantwortlich) out.leitung = out.verantwortlich;
  if (!out.behoben && out.ende) out.behoben = out.ende;
  return out;
}

/** Sets `key` in the front matter (other lines stay as they are); creates the block if needed. */
export function writeField(frontMatter: string, key: string, value: string): string {
  const clean = value.replace(/[\r\n]+/g, " ").trim();
  const bom = frontMatter.startsWith("﻿") ? "﻿" : "";
  const fm = frontMatter.slice(bom.length);
  if (!fm.startsWith("---\n")) return `${bom}---\n${key}: ${clean}\n---\n`;
  const close = fm.lastIndexOf("\n---");
  const inner = fm.slice(4, close);
  const lines = inner === "" ? [] : inner.split("\n");
  const at = lines.findIndex((l) => l.slice(0, l.indexOf(":")).trim() === key);
  const line = `${key}: ${clean}`;
  if (at >= 0) lines[at] = line;
  else lines.push(line);
  return `${bom}---\n${lines.join("\n")}\n${fm.slice(close + 1)}`;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Local time as `YYYY-MM-DD HH:MM` (the format of "beginn" and "behoben"). */
export function stamp(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "2026-12-01 14:02" → Date (local), or null. */
export function parseStamp(s: string | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec((s ?? "").trim());
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null;
}

/** "2026-12-01 14:02" → "01.12.2026 14:02" (anything else unchanged). */
export function showStamp(s: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}:\d{2}))?$/.exec(s.trim());
  return m ? `${m[3]}.${m[2]}.${m[1]}${m[4] ? ` ${m[4]}` : ""}` : s;
}

/** "1 Std. 23 Min.", "2 Tage 3 Std.", "12 Min." */
export function duration(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60_000));
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d > 0) return `${d} ${d === 1 ? "Tag" : "Tage"}${h ? ` ${h} Std.` : ""}`;
  if (h > 0) return `${h} Std.${m ? ` ${m} Min.` : ""}`;
  return `${m} Min.`;
}

/** Time from start to fix (or to now, while it runs), or null without a start. */
export function timeToFix(fields: Record<string, string>, now = new Date()): number | null {
  const start = parseStamp(fields.beginn);
  if (!start) return null;
  const end = parseStamp(fields.behoben) ?? now;
  return end.getTime() - start.getTime();
}

/** `**01.12. 14:07** Anna · Maßnahme · wichtig: text` – the backend writes the same without tags. */
export function timelineLine(user: string, text: string, d = new Date(), kind?: Kind | null, important = false): string {
  const tags = [kind ? KINDS.find((k) => k.id === kind)!.label : null, important ? IMPORTANT : null].filter(Boolean);
  const who = [user, ...tags].join(" · ");
  const body = entryText(text);
  // (A list right at the start goes below the entry's own line.)
  return `**${pad(d.getDate())}.${pad(d.getMonth() + 1)}. ${pad(d.getHours())}:${pad(d.getMinutes())}** ${who}:${body.startsWith("\n") ? "" : " "}${body}`;
}

/**
 * A list line as written or pasted ("- x", "* x", "• x", "1. x", "2) x"; from Word also
 * "o<Tab>x" and "§<Tab>x" (or several spaces) one level down): its level and Markdown, or null.
 */
export function listLine(raw: string): { level: number; md: string } | null {
  const m = /^([ \t]*)(?:([-*+•·▪◦‣])[ \t]+|([o§])(?:\t+| {2,})|(\d{1,3})[.)][ \t]+)(\S.*)$/.exec(raw);
  if (!m) return null;
  const indent = m[1].replace(/\t/g, "  ").length;
  // Word marks its second and third level with "o" and "§".
  const word = m[3] ? (m[3] === "o" ? 1 : 2) : 0;
  const level = Math.max(Math.floor(indent / 2), word);
  return { level, md: m[4] ? `${m[4]}. ${m[5].trim()}` : `- ${m[5].trim()}` };
}

/**
 * The text of a timeline entry as one list item: further lines become line breaks inside it
 * (blank lines dropped), lists stay lists inside the entry, and any other line that would
 * start Markdown of its own stays text (same rules as the backend's `entry_text`).
 */
export function entryText(text: string): string {
  let out = "";
  // What the last line was: the entry's start, text, a list item or a picture.
  let last: "start" | "text" | "list" | "image" = "start";
  for (const raw of text.split("\n")) {
    if (!raw.trim()) continue;
    const item = listLine(raw);
    if (item) {
      out += `${last === "list" ? "\n" : "\n\n"}  ${"  ".repeat(item.level)}${item.md}`;
      last = "list";
      continue;
    }
    const l = raw.trim();
    const image = /^!\[[^\]]*\]\(/.test(l);
    if (last === "start") out = l;
    else out += (image || last === "list" ? "\n\n  " : "  \n  ") + keepLineAsText(l);
    last = image ? "image" : "text";
  }
  return out;
}

/** A timeline entry, read from the plain text of its list item. */
export interface Entry {
  time: string;
  user: string;
  kind: Kind | LogKind | null;
  important: boolean;
  hidden: boolean;
  text: string;
  /** Offsets in the plain text: where "Anna · Maßnahme" starts and ends (before ": "). */
  headFrom: number;
  headTo: number;
}

/** "01.12. 14:07 Anna · Maßnahme · wichtig: text" → its parts; null for other lines. */
export function parseEntry(plain: string): Entry | null {
  const m = /^(\d{1,2}\.\d{1,2}\.(?:\d{2,4})? \d{1,2}:\d{2}) (.+?): /.exec(plain);
  if (!m) return null;
  const parts = m[2].split(" · ").map((s) => s.trim());
  const tags = parts.slice(1).map((t) => t.toLowerCase());
  const kind = ALL_KINDS.find((k) => tags.includes(k.label.toLowerCase()))?.id ?? null;
  return {
    time: m[1],
    user: parts[0],
    kind,
    important: tags.includes(IMPORTANT),
    hidden: tags.includes(HIDDEN),
    text: plain.slice(m[0].length),
    headFrom: m[1].length + 1,
    headTo: m[0].length - 2,
  };
}

/** "Anna · Maßnahme · wichtig" for an entry. */
export function entryHead(e: Pick<Entry, "user" | "kind" | "important" | "hidden">): string {
  const kind = e.kind ? ALL_KINDS.find((k) => k.id === e.kind)!.label : null;
  return [e.user, kind, e.important ? IMPORTANT : null, e.hidden ? HIDDEN : null].filter(Boolean).join(" · ");
}

/**
 * When `theirs` is `base` plus nothing but new timeline entries (someone added them
 * while this page was open), those entries; otherwise null.
 */
/** A Markdown heading line ("## Zeitlinie"); "#4711" in an entry's text is none. */
const isHeading = (line: string) => /^#{1,6}(\s|$)/.test(line);

/**
 * The lines of a timeline as whole entries: a "- " line with the lines that continue it
 * (after a line break, written indented by the backend and without indent by the editor).
 */
function entriesOf(lines: string[]): string[][] {
  const out: string[][] = [];
  for (const line of lines) {
    if (line.startsWith("- ")) out.push([line]);
    // Blank lines inside an entry hold its lists and pictures together.
    else if (out.length > 0) out[out.length - 1].push(line);
  }
  // …but none at an entry's end.
  return out.map((e) => {
    while (e.length > 1 && e[e.length - 1].trim() === "") e.pop();
    return e;
  });
}

export function timelineAdditions(base: string, theirs: string): string[] | null {
  return sectionAdditions(base, theirs, TIMELINE);
}

/** Like `timelineAdditions`, for the list below the heading `title`. */
export function sectionAdditions(base: string, theirs: string, title: string): string[] | null {
  if (base === theirs) return null;
  const a = base.split("\n");
  const b = theirs.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  // Something of base was changed or removed: not just additions.
  if (a.length - start - end !== 0) return null;
  const added = b.slice(start, b.length - end);
  while (added.length > 0 && added[0] === "") added.shift();
  // Only whole new entries (an entry with more lines comes with them).
  if (added.length === 0 || !added[0].startsWith("- ") || added.some(isHeading)) return null;
  // The additions must lie in the timeline section.
  const before = b.slice(0, start);
  const heading = [...before].reverse().find(isHeading);
  if (!heading || heading.replace(/^#+/, "").trim().toLowerCase() !== title.toLowerCase()) return null;
  return entriesOf(added).map((entry) => [entry[0].slice(2), ...entry.slice(1)].join("\n"));
}

/** Where a section's list ends in the editor (to append to it), or where its heading ends. */
function sectionTarget(editor: Editor, title: string, listType: string): { listStart: number; listEnd: number; headingEnd: number } {
  let headingEnd = -1;
  let listEnd = -1;
  let listStart = -1;
  let done = false;
  editor.state.doc.forEach((node, offset) => {
    if (done) return;
    if (node.type.name === "heading") {
      if (headingEnd >= 0) {
        done = true;
        return;
      }
      // A section is a "## …" (the page's "# title" may read the same, e.g. a server "Logbuch").
      if ((node.attrs.level ?? 2) >= 2 && node.textContent.trim().toLowerCase() === title.toLowerCase())
        headingEnd = offset + node.nodeSize;
      return;
    }
    if (headingEnd >= 0 && node.type.name === listType) {
      if (listStart < 0) listStart = offset + 1;
      listEnd = offset + node.nodeSize - 1;
    }
  });
  return { listStart, listEnd, headingEnd };
}

/**
 * Appends list items (parsed from Markdown lines) to the list of a section, creating what is
 * missing: a new section goes at the end, or right above the section `before` when there is one.
 */
export function appendToSection(editor: Editor, title: string, lines: string[], atStart = false, before?: string): boolean {
  if (lines.length === 0 || editor.isDestroyed) return false;
  const parsed = parseMarkdown(lines.join("\n") + "\n") as JSONContent;
  const list = parsed.content?.find((n) => n.type === "bulletList" || n.type === "taskList");
  const items = list?.content ?? [];
  if (!list || items.length === 0) return false;
  const { listStart, listEnd, headingEnd } = sectionTarget(editor, title, list.type!);
  const chain = editor.chain().setMeta("addToHistory", false);
  if (listEnd >= 0) return chain.insertContentAt(atStart ? listStart : listEnd, items).run();
  if (headingEnd >= 0) return chain.insertContentAt(headingEnd, list).run();
  let at = editor.state.doc.content.size;
  if (before) {
    editor.state.doc.forEach((node, offset) => {
      if (at === editor.state.doc.content.size && node.type.name === "heading" && (node.attrs.level ?? 2) >= 2)
        if (node.textContent.trim().toLowerCase() === before.toLowerCase()) at = offset;
    });
  }
  return chain.insertContentAt(at, [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: title }] }, list]).run();
}

/** Adds entries (Markdown, without "- ") at the end of the timeline list in the editor. */
export function insertTimelineEntries(editor: Editor, entries: string[]): boolean {
  return appendToSection(
    editor,
    TIMELINE,
    entries.map((e) => `- ${e}`),
  );
}

/** Adds the checklist tasks (`- [ ] …`) to "Maßnahmen" that are not there yet; returns how many. */
export function addMissingTasks(editor: Editor, tasks: string[]): number {
  const have = new Set<string>();
  editor.state.doc.descendants((node) => {
    if (node.type.name === "taskItem") have.add(node.textContent.trim().toLowerCase());
  });
  const missing = tasks.filter(
    (t) =>
      !have.has(
        t
          .replace(/^- \[[ xX]\] /, "")
          .trim()
          .toLowerCase(),
      ),
  );
  if (missing.length > 0) appendToSection(editor, "Maßnahmen", missing);
  return missing.length;
}

const TASK_LINE = /^\s*[-*+]\s+\[[ xX]\]\s+(.*\S)\s*$/;
const taskKey = (text: string) => plain(text).trim().toLowerCase();

/**
 * The Markdown variant of `addMissingTasks`, for a page that is not open for editing: adds the
 * checklist tasks (`- [ ] …`) that are not on the page yet to the end of "Maßnahmen" (made when missing).
 */
export function addMissingTasksToMarkdown(md: string, tasks: string[], title = "Maßnahmen"): { md: string; added: number } {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const have = new Set<string>();
  for (const l of lines) {
    const m = TASK_LINE.exec(l);
    if (m) have.add(taskKey(m[1]));
  }
  const missing: string[] = [];
  for (const t of tasks) {
    const key = taskKey(t.replace(/^- \[[ xX]\] /, ""));
    if (have.has(key)) continue;
    have.add(key);
    missing.push(t);
  }
  if (missing.length === 0) return { md, added: 0 };
  const head = lines.findIndex((l) => /^#{2,6}\s/.test(l) && l.replace(/^#+/, "").trim().toLowerCase() === title.toLowerCase());
  if (head < 0) {
    const out = `${lines.join("\n").replace(/\n+$/, "")}\n\n## ${title}\n\n${missing.join("\n")}\n`;
    return { md: out, added: missing.length };
  }
  let end = lines.findIndex((l, i) => i > head && isHeading(l));
  if (end < 0) end = lines.length;
  let last = end - 1;
  while (last > head && lines[last].trim() === "") last--;
  // Right below the section's task list; after anything else (or nothing), as a list of its own.
  const block = last > head && TASK_LINE.test(lines[last]) ? missing : ["", ...missing];
  if (last + 1 >= end && end < lines.length) block.push("");
  lines.splice(last + 1, 0, ...block);
  return { md: lines.join("\n"), added: missing.length };
}

/** The text of a `## title` section of Markdown (without the heading). */
export function sectionText(md: string, title: string): string {
  const out: string[] = [];
  let inside = false;
  for (const line of md.split("\n")) {
    if (isHeading(line)) {
      inside = /^##/.test(line) && line.replace(/^#+/, "").trim().toLowerCase() === title.toLowerCase();
      continue;
    }
    if (inside) out.push(line);
  }
  return out.join("\n").trim();
}

/** Markdown without emphasis markers and link targets, for plain text. */
export const plain = (s: string) =>
  s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "(Bild)")
    .replace(/\*\*|__|`/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");

/** A short status message for mail or chat. */
export function statusMessage(fields: Record<string, string>, title: string, body: string, now = new Date()): string {
  const prio = fields.prioritaet || "P3";
  const lines = [
    `Störung ${fields.nummer}: ${title}`,
    `Stand: ${phaseLabel(fields.status)} · Priorität ${prio} (${PRIORITY_HINT[prio]?.split(" – ")[0] ?? ""})`,
  ];
  if (fields.systeme) lines.push(`Betroffen: ${fields.systeme}`);
  const impact = plain(sectionText(body, "Auswirkung").split("\n\n")[0] ?? "");
  if (impact && impact !== "Wer oder was ist betroffen?") lines.push(`Auswirkung: ${impact.replace(/\n/g, " ")}`);
  const entries = sectionText(body, TIMELINE)
    .split("\n")
    .filter((l) => l.startsWith("- "))
    .map((l) => parseEntry(plain(l.slice(2))))
    .filter((e): e is Entry => !!e && !e.hidden);
  const last = entries[entries.length - 1];
  if (last) lines.push(`Aktuell (${last.time}): ${last.text}`);
  if (isOpen(fields.status) && UPDATE_EVERY[prio]) {
    const next = new Date(now.getTime() + UPDATE_EVERY[prio] * 60_000);
    lines.push(`Nächste Meldung: gegen ${pad(next.getHours())}:${pad(next.getMinutes())} Uhr`);
  } else if (!isOpen(fields.status) && fields.behoben) {
    lines.push(`Behoben seit: ${showStamp(fields.behoben)}`);
  }
  const contact = fields.kommunikation || fields.leitung;
  if (contact) lines.push(`Ansprechpartner: ${contact}`);
  return lines.join("\n");
}

/** For export: hidden timeline entries go, the fields come as tables below the heading. */
export function withFieldTable(frontMatter: string, body: string): string {
  const f = readFields(frontMatter);
  if (!f.nummer) return body;
  const cell = (s: string | undefined) => (s && s.trim() ? s.replace(/\|/g, "/") : "–");
  const fix = timeToFix(f);
  const table =
    "| Phase | Priorität | Systeme | Beginn | Behoben | Dauer |\n" +
    "| --- | --- | --- | --- | --- | --- |\n" +
    `| ${phaseLabel(f.status)} | ${cell(f.prioritaet)} | ${cell(f.systeme)} | ${cell(showStamp(f.beginn ?? ""))} | ${cell(showStamp(f.behoben ?? ""))} | ${f.behoben && fix !== null ? duration(fix) : "–"} |\n\n` +
    "| Leitung | Technik | Kommunikation |\n" +
    "| --- | --- | --- |\n" +
    `| ${cell(f.leitung)} | ${cell(f.technik)} | ${cell(f.kommunikation)} |\n`;
  // Hidden entries stay out, with all their lines (text, pictures).
  let inTimeline = false;
  let skipping = false;
  const lines = body.split("\n").filter((l) => {
    if (isHeading(l)) {
      inTimeline = l.replace(/^#+/, "").trim().toLowerCase() === TIMELINE.toLowerCase();
      skipping = false;
      return true;
    }
    if (!inTimeline) return true;
    if (l.startsWith("- ")) {
      skipping = !!parseEntry(plain(l.slice(2)))?.hidden;
      return !skipping;
    }
    if (l.trim() === "") {
      skipping = false;
      return true;
    }
    return !skipping;
  });
  const at = lines.findIndex((l) => l.startsWith("# "));
  if (at < 0) return `${table}\n${lines.join("\n")}`;
  return [...lines.slice(0, at + 1), "", table, ...lines.slice(at + 1)].join("\n");
}

/** The entries of the systems page, in order: name and the link to its runbook, if any. */
export function readSystems(md: string): { name: string; href: string | null }[] {
  const out: { name: string; href: string | null }[] = [];
  for (const line of md.split("\n")) {
    const item = /^\s*[-*] (.+)$/.exec(line)?.[1].trim();
    if (!item) continue;
    const link = /^\[([^\]]+)\]\((<[^>]+>|[^)\s]+)\)/.exec(item);
    if (link) out.push({ name: link[1].trim(), href: link[2].replace(/^<|>$/g, "") });
    else out.push({ name: plain(item), href: null });
  }
  return out;
}
