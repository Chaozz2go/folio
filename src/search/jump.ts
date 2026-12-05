import type { Node as PMNode } from "@tiptap/pm/model";

/** Words of a search query, lowercased; punctuation is ignored (like the Rust search). */
export function queryTerms(q: string): string[] {
  return fold(q)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 0);
}

/** Lowercases char by char, so offsets stay aligned with the original text. */
export function fold(s: string): string {
  let out = "";
  for (const c of s) {
    const l = c.toLowerCase();
    out += l.length === c.length ? l : c;
  }
  return out;
}

const isWordChar = (c: string) => /[\p{L}\p{N}]/u.test(c);

/**
 * Where the search words are in a page: the words as one run (the typed
 * sentence) if the page has them, otherwise the first word found.
 */
export function findInDoc(doc: PMNode, terms: string[], nth = 0): { from: number; to: number } | null {
  if (terms.length === 0) return null;
  // Flat text of the page; `pos[i]` is the document position of char i (-1: block gap).
  let text = "";
  const pos: number[] = [];
  doc.descendants((node, at) => {
    if (node.isText) {
      const t = fold(node.text ?? "");
      for (let i = 0; i < t.length; i++) pos.push(at + i);
      text += t;
    } else if (node.isBlock || node.isLeaf) {
      text += " ";
      pos.push(-1);
    }
  });

  // The n-th of equal places (a task that is there twice), when asked for.
  let m: Span | null = null;
  if (nth > 0) {
    let from = 0;
    for (let k = 0; k <= nth; k++) {
      const hit = phraseIn(text.slice(from), terms) ?? (terms.length === 1 ? firstWordIn(text.slice(from), terms) : null);
      if (!hit) break;
      if (k === nth) m = { start: hit.start + from, end: hit.end + from };
      from += hit.end;
    }
  }
  m ??= phraseIn(text, terms) ?? clusterIn(text, terms) ?? firstWordIn(text, terms);
  return m ? { from: pos[m.start], to: pos[m.end - 1] + 1 } : null;
}

/**
 * Index of the PDF page (0-based) to show: the first with the typed sentence,
 * else the first with all words, else the first with any word.
 */
export function findPage(pages: string[], terms: string[]): number | null {
  if (terms.length === 0) return null;
  const folded = pages.map(fold);
  const tests = [
    (t: string) => phraseIn(t, terms) !== null,
    (t: string) => terms.every((w) => t.includes(w)),
    (t: string) => firstWordIn(t, terms) !== null,
  ];
  for (const test of tests) {
    const i = folded.findIndex(test);
    if (i >= 0) return i;
  }
  return null;
}

type Span = { start: number; end: number };

/** The typed sentence (or most of it, close together) in folded `text`. */
export function sentenceIn(text: string, terms: string[]): Span | null {
  return phraseIn(text, terms) ?? clusterIn(text, terms);
}

/** The words as consecutive words of folded `text` (first may end a word, last may start one). */
function phraseIn(text: string, terms: string[]): Span | null {
  const n = terms.length;
  if (n < 2) return null;
  const words: [number, number][] = [];
  for (let i = 0; i < text.length; ) {
    if (isWordChar(text[i])) {
      const s = i;
      while (i < text.length && isWordChar(text[i])) i++;
      words.push([s, i]);
    } else i++;
  }
  for (let w = 0; w + n <= words.length; w++) {
    const fits = terms.every((t, j) => {
      const word = text.slice(words[w + j][0], words[w + j][1]);
      if (j === 0) return word.endsWith(t);
      if (j === n - 1) return word.startsWith(t);
      return word === t;
    });
    if (fits) return { start: words[w][1] - terms[0].length, end: words[w + n - 1][0] + terms[n - 1].length };
  }
  return null;
}

/**
 * Where most of the different words stand close together (a sentence with a
 * word missing): from the first to the last of them. Only for several words.
 */
function clusterIn(text: string, terms: string[]): Span | null {
  // Two words are just "both somewhere": the first word found says enough.
  if (terms.length < 3) return null;
  const words = wordSpans(text);
  const masks = words.map(([a, b]) => {
    const word = text.slice(a, b);
    return terms.reduce((m, t, j) => (word.includes(t) ? m | (1 << j) : m), 0);
  });
  const span = terms.length + 4;
  let best: { n: number; width: number; start: number; end: number } | null = null;
  for (let i = 0; i < masks.length; i++) {
    if (!masks[i]) continue;
    let mask = 0;
    let lastNew = i;
    let lastAny = i;
    for (let k = i; k < Math.min(i + span, masks.length); k++) {
      if (!masks[k]) continue;
      if (masks[k] & ~mask) lastNew = k;
      lastAny = k;
      mask |= masks[k];
    }
    const n = bitCount(mask);
    const width = lastNew - i;
    // Most words; among equals, the tightest group (the sentence, not words strewn about).
    if (n >= 2 && (!best || n > best.n || (n === best.n && width < best.width)))
      best = { n, width, start: words[i][0], end: words[lastAny][1] };
  }
  return best && { start: best.start, end: best.end };
}

const bitCount = (m: number) => {
  let n = 0;
  for (; m; m &= m - 1) n++;
  return n;
};

function wordSpans(text: string): [number, number][] {
  const words: [number, number][] = [];
  for (let i = 0; i < text.length; ) {
    if (isWordChar(text[i])) {
      const s = i;
      while (i < text.length && isWordChar(text[i])) i++;
      words.push([s, i]);
    } else i++;
  }
  return words;
}

/** The earliest occurrence of any word in folded `text`. */
function firstWordIn(text: string, terms: string[]): Span | null {
  let best: Span | null = null;
  for (const t of terms) {
    const at = text.indexOf(t);
    if (at >= 0 && (!best || at < best.start)) best = { start: at, end: at + t.length };
  }
  return best;
}

const MAX_AGE_MS = 10_000;
let pending: { pageId: string; terms: string[]; nth: number; at: number } | null = null;

/** Asks the editor of `pageId` to show the search match (it may open only later); `nth`: which of equal places. */
export function requestJump(pageId: string, query: string, nth = 0) {
  pending = { pageId, terms: queryTerms(query), nth, at: Date.now() };
  window.dispatchEvent(new CustomEvent("buchapp:jump"));
}

/** The search words waiting for `pageId` and which of equal places, once; `null` when there are none. */
export function takeJumpTarget(pageId: string): { terms: string[]; nth: number } | null {
  if (!pending || pending.pageId !== pageId) return null;
  const { terms, nth, at } = pending;
  pending = null;
  return Date.now() - at <= MAX_AGE_MS ? { terms, nth } : null;
}

/** The search words waiting for `pageId`, once; `null` when there are none. */
export function takeJump(pageId: string): string[] | null {
  return takeJumpTarget(pageId)?.terms ?? null;
}
