/**
 * Platzhalter in Vorlagen: `{{Server}}`, `{{Ticket}}` … are asked for when a page is made from
 * the template and put in everywhere they stand (also in code blocks). Some fill themselves:
 * `{{Datum}}`, `{{Uhrzeit}}`, `{{Jahr}}`, `{{Ich}}` (the user's name) and `{{Titel}}` (the page's).
 */

const PATTERN = /\{\{\s*([^{}\n]{1,60}?)\s*\}\}/g;

/** The placeholders that fill themselves, by their name in lower case. */
export const AUTOMATIC = ["datum", "uhrzeit", "jahr", "ich", "titel"];

export const isAutomatic = (name: string) => AUTOMATIC.includes(name.trim().toLowerCase());

/** The placeholders to ask for, each once, in the order they first appear. */
export function placeholders(text: string): string[] {
  const seen = new Map<string, string>();
  for (const m of text.matchAll(PATTERN)) {
    const name = m[1].trim();
    const key = name.toLowerCase();
    if (!isAutomatic(name) && !seen.has(key)) seen.set(key, name);
  }
  return [...seen.values()];
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The values of the automatic placeholders. */
export function automaticValues(user: string, title: string, now = new Date()): Record<string, string> {
  return {
    datum: `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()}`,
    uhrzeit: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    jahr: String(now.getFullYear()),
    ich: user.trim(),
    titel: title.trim(),
  };
}

/**
 * Puts the values in. `values` is by name (any letter case); a placeholder without a value (or
 * with an empty one) stays as it is, so it shows on the page what is still to fill in.
 */
export function fill(text: string, values: Record<string, string>): string {
  const byKey = new Map(Object.entries(values).map(([k, v]) => [k.trim().toLowerCase(), v.trim()]));
  return text.replace(PATTERN, (whole, name: string) => byKey.get(name.trim().toLowerCase()) || whole);
}
