import type { Editor, JSONContent } from "@tiptap/core";
import { parseMarkdown } from "../editor/markdown";

/** Statuses in order; the last two count as done. */
export const STATUSES = ["offen", "in Bearbeitung", "gelöst", "geschlossen"] as const;
export const PRIORITIES = ["P1", "P2", "P3", "P4"] as const;
export const PRIORITY_HINT: Record<string, string> = {
  P1: "Kritisch – viele betroffen, sofort",
  P2: "Hoch – wichtiger Dienst gestört",
  P3: "Mittel – eingeschränkt, Umgehung möglich",
  P4: "Niedrig – kleine Störung",
};
export const TIMELINE = "Zeitlinie";

export const isOpen = (status: string) => status !== "gelöst" && status !== "geschlossen";

/** The `key: value` lines of a front matter block (`---\n…\n---\n`). */
export function readFields(frontMatter: string): Record<string, string> {
  const out: Record<string, string> = {};
  const inner = frontMatter.replace(/^﻿/, "").replace(/^---\n/, "").replace(/\n---\n?$/, "");
  for (const line of inner.split("\n")) {
    const i = line.indexOf(":");
    if (i <= 0) continue;
    out[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"(.*)"$/, "$1");
  }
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

/** Local time as `YYYY-MM-DD HH:MM` (the format of "beginn" and "ende"). */
export function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** `**01.12. 14:07** Anna: text` – the same format the backend writes. */
export function timelineLine(user: string, text: string, d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `**${p(d.getDate())}.${p(d.getMonth() + 1)}. ${p(d.getHours())}:${p(d.getMinutes())}** ${user}: ${text.replace(/[\r\n]+/g, " ").trim()}`;
}

/** "2026-12-01 14:02" → "01.12.2026 14:02" (anything else unchanged). */
export function showStamp(s: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}:\d{2}))?$/.exec(s.trim());
  return m ? `${m[3]}.${m[2]}.${m[1]}${m[4] ? ` ${m[4]}` : ""}` : s;
}

/**
 * When `theirs` is `base` plus nothing but new timeline entries (someone added them
 * while this page was open), those entries; otherwise null.
 */
export function timelineAdditions(base: string, theirs: string): string[] | null {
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
  const items = added.filter((l) => l !== "");
  if (items.length === 0 || !items.every((l) => l.startsWith("- "))) return null;
  // The additions must lie in the timeline section.
  const before = b.slice(0, start);
  const heading = [...before].reverse().find((l) => l.startsWith("#"));
  if (!heading || heading.replace(/^#+/, "").trim().toLowerCase() !== TIMELINE.toLowerCase()) return null;
  return items.map((l) => l.slice(2));
}

/** Adds entries (Markdown, without "- ") at the end of the timeline list in the editor. */
export function insertTimelineEntries(editor: Editor, entries: string[]): boolean {
  if (entries.length === 0 || editor.isDestroyed) return false;
  const parsed = parseMarkdown(entries.map((e) => `- ${e}`).join("\n") + "\n") as JSONContent;
  const list = parsed.content?.find((n) => n.type === "bulletList");
  const items = list?.content ?? [];
  if (items.length === 0) return false;
  const { doc } = editor.state;
  let headingEnd = -1;
  let listEnd = -1;
  doc.forEach((node, offset) => {
    if (headingEnd >= 0 && listEnd < 0 && node.type.name === "heading") {
      listEnd = -2; // the next section starts: no list in the timeline
    }
    if (node.type.name === "heading" && node.textContent.trim().toLowerCase() === TIMELINE.toLowerCase()) {
      headingEnd = offset + node.nodeSize;
      listEnd = -1;
      return;
    }
    if (headingEnd >= 0 && listEnd === -1 && node.type.name === "bulletList") {
      listEnd = offset + node.nodeSize - 1;
    }
  });
  const chain = editor.chain().setMeta("addToHistory", false);
  if (listEnd >= 0) return chain.insertContentAt(listEnd, items).run();
  if (headingEnd >= 0) return chain.insertContentAt(headingEnd, list!).run();
  return chain
    .insertContentAt(doc.content.size, [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: TIMELINE }] },
      list!,
    ])
    .run();
}

/** For export: the incident's fields as a table right below its heading. */
export function withFieldTable(frontMatter: string, body: string): string {
  const f = readFields(frontMatter);
  if (!f.nummer) return body;
  const cell = (s: string | undefined) => (s && s.trim() ? s.replace(/\|/g, "/") : "–");
  const table =
    "| Status | Priorität | Systeme | Beginn | Ende | Verantwortlich |\n" +
    "| --- | --- | --- | --- | --- | --- |\n" +
    `| ${cell(f.status)} | ${cell(f.prioritaet)} | ${cell(f.systeme)} | ${cell(showStamp(f.beginn ?? ""))} | ${cell(showStamp(f.ende ?? ""))} | ${cell(f.verantwortlich)} |\n`;
  const lines = body.split("\n");
  const at = lines.findIndex((l) => l.startsWith("# "));
  if (at < 0) return `${table}\n${body}`;
  return [...lines.slice(0, at + 1), "", table, ...lines.slice(at + 1)].join("\n");
}
