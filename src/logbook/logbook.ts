import type { Editor } from "@tiptap/core";
import { LOGBOOK, LOG_KINDS, appendToSection, entryText, sectionAdditions, type LogKind } from "../incident/incident";

export { LOGBOOK, LOG_KINDS, type LogKind };

const pad = (n: number) => String(n).padStart(2, "0");

/** "**04.12.2026 13:10** Chris · Wartung: text" (a server's logbook keeps the year). */
export function logLine(user: string, text: string, d = new Date(), kind: string | null = null): string {
  const label = LOG_KINDS.find((k) => k.id === kind)?.label;
  const who = label ? `${user} · ${label}` : user;
  const body = entryText(text);
  return `**${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}** ${who}:${body.startsWith("\n") ? "" : " "}${body}`;
}

/** Puts entries (Markdown, without "- ") at the top of the page's logbook, newest first. */
export function insertLogEntries(editor: Editor, entries: string[]): boolean {
  return appendToSection(
    editor,
    LOGBOOK,
    entries.map((e) => `- ${e}`),
    true,
  );
}

/** Puts a maintenance task ("Updates monatlich bis …", without "- [ ] ") into the page's "Wartung", above the logbook. */
export function insertPlanTask(editor: Editor, task: string): boolean {
  return appendToSection(editor, "Wartung", [`- [ ] ${task}`], false, LOGBOOK);
}

/** Entries someone else put into the logbook while the page was open (see `timelineAdditions`). */
export function logAdditions(base: string, theirs: string): string[] | null {
  return sectionAdditions(base, theirs, LOGBOOK);
}
