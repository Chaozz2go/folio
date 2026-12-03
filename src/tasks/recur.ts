/**
 * Recurring tasks: "- [ ] Backup-Band wechseln jeden Montag bis 07.12.2026". Ticked off,
 * the task comes back below with the next date (never one in the past).
 */

const WEEKDAYS = ["sonntag", "montag", "dienstag", "mittwoch", "donnerstag", "freitag", "samstag"];

type Step = (d: Date) => Date;

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** Months on, at the same day or the month's last (31.01. → 28.02.). */
const addMonths = (d: Date, n: number) => {
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last));
};

const RHYTHM =
  /(?:^|[\s(])(täglich|jeden tag|wöchentlich|jede woche|monatlich|jeden monat|jährlich|jedes jahr|jeden (montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)|alle (\d{1,3}) (tage|wochen|monate|jahre))(?=$|[\s,.;)])/i;

/** How the task steps on, or null if it has no rhythm. */
function stepOf(text: string): Step | null {
  const m = RHYTHM.exec(text);
  if (!m) return null;
  const what = m[1].toLowerCase();
  if (m[2]) {
    const day = WEEKDAYS.indexOf(m[2].toLowerCase());
    return (d) => addDays(d, ((day - d.getDay() + 7) % 7) || 7);
  }
  if (m[3]) {
    const n = Math.max(1, Number(m[3]));
    const unit = m[4].toLowerCase();
    if (unit === "tage") return (d) => addDays(d, n);
    if (unit === "wochen") return (d) => addDays(d, 7 * n);
    if (unit === "monate") return (d) => addMonths(d, n);
    return (d) => addMonths(d, 12 * n);
  }
  if (what === "täglich" || what === "jeden tag") return (d) => addDays(d, 1);
  if (what === "wöchentlich" || what === "jede woche") return (d) => addDays(d, 7);
  if (what === "monatlich" || what === "jeden monat") return (d) => addMonths(d, 1);
  return (d) => addMonths(d, 12);
}

const DATE = /(\d{1,2})\.(\d{1,2})\.(\d{4})/;

const fmt = (d: Date) =>
  `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;

/** The task as it comes back after ticking it off, or null if it does not recur. */
export function renewed(text: string, today = new Date()): string | null {
  const step = stepOf(text);
  if (!step) return null;
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const m = DATE.exec(text);
  const due = m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : null;
  let next = step(due && !Number.isNaN(due.getTime()) ? due : day);
  for (let i = 0; next <= day && i < 5000; i++) next = step(next);
  return m ? text.replace(DATE, fmt(next)) : `${text.trimEnd()} bis ${fmt(next)}`;
}
