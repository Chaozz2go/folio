import type { Runbook } from "../api/types";
import { splitFrontMatter } from "../editor/markdown";

/** Characters a link destination must not contain as they are (as the backend encodes them). */
const ENCODED = new Set([" ", "%", "(", ")", "<", ">", "[", "]", "#", "?", "\\"]);

/** The Markdown destination written on page `fromPageId` for a link to `id`: up to the shelf folder, then down. */
export function hrefFor(fromPageId: string, id: string): string {
  let out = "";
  for (const c of id) {
    if (ENCODED.has(c) || /\p{Cc}/u.test(c)) {
      for (const b of new TextEncoder().encode(c)) out += `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
    } else out += c;
  }
  return `${"../".repeat(Math.max(fromPageId.split("/").length - 1, 0))}${out}`;
}

/** `Shibboleth, LDAP` → `["Shibboleth", "LDAP"]`. */
export const splitSystems = (s: string | undefined) =>
  (s ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/** The runbooks for the chosen systems, and the systems that have none. */
export function runbooksFor(all: Runbook[], systems: string[]): { found: Runbook[]; missing: string[] } {
  const lower = systems.map((s) => s.toLowerCase());
  const found = all.filter((r) => r.systems.some((s) => lower.includes(s.toLowerCase())));
  const covered = new Set(found.flatMap((r) => r.systems.map((s) => s.toLowerCase())));
  return { found, missing: systems.filter((s) => !covered.has(s.toLowerCase())) };
}

/** The checklist of a runbook page as open tasks (`- [ ] …`), ticks removed, nesting flattened. */
export function runbookTasks(md: string): string[] {
  const { body } = splitFrontMatter(md.replace(/\r\n/g, "\n"));
  const out: string[] = [];
  let fence = false;
  for (const line of body.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) continue;
    const m = /^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]\s+(.*\S)\s*$/.exec(line);
    if (m) out.push(`- [ ] ${m[1]}`);
  }
  return out;
}

/** A new runbook page: fields and an outline to fill in. */
export function newRunbookMarkdown(title: string, systems: string, owner: string): string {
  return `---
art: runbook
systeme: ${systems}
verantwortlich: ${owner}
---
# ${title}

## Wofür

Welches System, welche Störung? Woran merkt man sie?

## Prüfschritte

- [ ] System erreichbar?
- [ ] Logs angesehen

## Wiederherstellung

1. 

## Ansprechpartner

- 
`;
}

/** "2026-11-28" → "28.11.2026". */
export const showDate = (d: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : d;
};
