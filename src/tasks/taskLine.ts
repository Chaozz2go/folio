/** A task line from the "Neue Aufgabe" form, written the way the task list reads it. */
export { rhythmOf } from "./recur";

export interface TaskFields {
  text: string;
  /** Who it is for (empty: nobody in particular). */
  who: string;
  /** Due date from an <input type="date"> (yyyy-mm-dd) or empty. */
  due: string;
  /** One of REPEATS (empty: once). */
  repeat: string;
}

/** The rhythms offered in the form. */
export const REPEATS: { value: string; label: string }[] = [
  { value: "", label: "Einmalig" },
  { value: "täglich", label: "Täglich" },
  { value: "wöchentlich", label: "Wöchentlich" },
  ...["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"].map((d) => ({
    value: `jeden ${d}`,
    label: `Jeden ${d}`,
  })),
  { value: "alle 2 Wochen", label: "Alle 2 Wochen" },
  { value: "monatlich", label: "Monatlich" },
  { value: "alle 3 Monate", label: "Alle 3 Monate (Quartal)" },
  { value: "alle 6 Monate", label: "Alle 6 Monate" },
  { value: "jährlich", label: "Jährlich" },
];

/**
 * "Backup-Band wechseln @Chris jeden Montag bis 07.12.2026": the person with @ (the line goes
 * when it is ticked off), the rhythm at the end where the task list looks for it.
 */
export function taskLine({ text, who, due, repeat }: TaskFields): string {
  const parts = [text.trim().replace(/\s+/g, " ")];
  const person = who.trim().replace(/^@+/, "").replace(/\s+/g, " ");
  if (person) parts.push(`@${person}`);
  if (repeat) parts.push(repeat);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(due);
  if (m) parts.push(`bis ${m[3]}.${m[2]}.${m[1]}`);
  return parts.join(" ");
}
