import type { MyMention } from "../api/types";

/**
 * Which mentions were seen ("Gesehen") or already announced, on this computer. A mention is
 * known by its place and words (area, page, comment or text), not its line: lines move.
 */
const SEEN = "folio.mentions.seen";
const ANNOUNCED = "folio.mentions.announced";
const KEEP = 500;

export const mentionKey = (m: MyMention) => `${m.area}|${m.pageId}|${m.comment ?? m.text}`;

function read(key: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function add(key: string, values: string[]) {
  try {
    const all = [...read(key).filter((v) => !values.includes(v)), ...values];
    localStorage.setItem(key, JSON.stringify(all.slice(-KEEP)));
  } catch {
    // only a convenience
  }
}

/** The mentions not marked as seen. */
export function unseen(list: MyMention[]): MyMention[] {
  const seen = new Set(read(SEEN));
  return list.filter((m) => !seen.has(mentionKey(m)));
}

export function markSeen(m: MyMention) {
  add(SEEN, [mentionKey(m)]);
}

/** The unseen mentions not announced yet; from now on they count as announced. */
export function takeNew(list: MyMention[]): MyMention[] {
  const told = new Set(read(ANNOUNCED));
  const fresh = unseen(list).filter((m) => !told.has(mentionKey(m)));
  if (fresh.length) add(ANNOUNCED, fresh.map(mentionKey));
  return fresh;
}
