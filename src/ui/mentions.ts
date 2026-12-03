import type { MyMention } from "../api/types";

/**
 * Which mentions were seen ("Gesehen") or already announced, on this computer. A mention is
 * known by its place and words (area, page, comment or text), not its line: lines move.
 */
const SEEN = "folio.mentions.seen";
/** Fired on the window when mentions were marked as seen (the badge counts again). */
export const MENTIONS_SEEN = "folio:mentions-seen";
const ANNOUNCED = "folio.mentions.announced";
const KEEP = 5000;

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

export function markSeen(...list: MyMention[]) {
  add(SEEN, list.map(mentionKey));
  window.dispatchEvent(new CustomEvent(MENTIONS_SEEN));
}

/**
 * The unseen mentions not announced yet; from now on they count as announced. The very first
 * time (nothing announced on this computer yet) all count as known: old mentions are no news.
 * What `me` wrote in a comment is not announced to `me`.
 */
export function takeNew(list: MyMention[], me = ""): MyMention[] {
  let first = false;
  try {
    first = localStorage.getItem(ANNOUNCED) === null;
  } catch {
    // no storage: announce as usual
  }
  const told = new Set(read(ANNOUNCED));
  const mine = (m: MyMention) => !!m.comment && !!me && m.by.toLowerCase() === me.toLowerCase();
  const fresh = unseen(list).filter((m) => !told.has(mentionKey(m)));
  if (first) {
    add(ANNOUNCED, fresh.map(mentionKey));
    try {
      if (fresh.length === 0) localStorage.setItem(ANNOUNCED, "[]");
    } catch {
      // only a convenience
    }
    return [];
  }
  if (fresh.length) add(ANNOUNCED, fresh.map(mentionKey));
  return fresh.filter((m) => !mine(m));
}
