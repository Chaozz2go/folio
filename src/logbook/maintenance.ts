/**
 * Recurring maintenance of a server: tasks in the section "Wartung" of its logbook page
 * ("- [ ] Windows-Updates einspielen @Chris monatlich bis 15.01.2027"). Done, the next turn
 * takes the line's place and the logbook gets "Wartung: Windows-Updates einspielen".
 */
import { rhythmOf } from "../tasks/recur";

/** The section of a server page with its maintenance plan. */
export const PLAN = "Wartung";

/** What was done, for the logbook: the task without rhythm, due date and person. */
export function maintenanceLabel(text: string): string {
  let t = text.replace(/\bbis\s+\d{1,2}\.\d{1,2}\.(\d{4})?/gi, " ");
  const rhythm = rhythmOf(text);
  if (rhythm) {
    const at = t.toLowerCase().lastIndexOf(rhythm.toLowerCase());
    if (at >= 0) t = t.slice(0, at) + t.slice(at + rhythm.length);
  }
  return t
    .replace(/@[\p{L}._-]+(\s+\p{Lu}[\p{L}-]*)?/gu, " ")
    .replace(/\s[—–]\s*[\p{L}' -]+$/u, " ")
    .replace(/\s+/g, " ")
    .replace(/[\s,;:—–-]+$/u, "")
    .trim();
}

/** The task's due day ("bis dd.mm.yyyy"), or null. */
export function dueOf(text: string): Date | null {
  const m = /\bbis\s+(\d{1,2})\.(\d{1,2})\.(\d{4})/i.exec(text);
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Whole days from today until the due day (negative: overdue). */
export function daysUntil(due: Date, today = new Date()): number {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((due.getTime() - start.getTime()) / 86_400_000);
}

/** "überfällig seit 3 Tagen", "heute fällig", "in 5 Tagen". */
export function dueText(days: number): string {
  if (days < -1) return `seit ${-days} Tagen überfällig`;
  if (days === -1) return "seit gestern überfällig";
  if (days === 0) return "heute fällig";
  if (days === 1) return "morgen fällig";
  return `in ${days} Tagen fällig`;
}
