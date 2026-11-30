import { fold, sentenceIn } from "../search/jump";

const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);

/** Ranges of `terms` in `text`; words of up to 3 letters only as whole words. */
function ranges(text: string, terms: string[]): [number, number][] {
  const low = fold(text);
  const found: [number, number][] = [];
  for (const t of terms) {
    for (let at = low.indexOf(t); at >= 0; at = low.indexOf(t, at + 1)) {
      const end = at + t.length;
      if (t.length <= 3 && (isWordChar(low[at - 1]) || isWordChar(low[end]))) continue;
      found.push([at, end]);
    }
  }
  found.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const r of found) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}

/**
 * Marks the search words in a pdf.js text layer (yellow) and returns the marks
 * in reading order: only the typed sentence when the page has it, otherwise
 * every search word.
 */
export function markTerms(layer: HTMLElement, terms: string[]): HTMLElement[] {
  const words = [...new Set(terms.filter((t) => t.length > 0))];
  if (words.length === 0) return [];
  const spans = [...layer.querySelectorAll<HTMLElement>("span:not(.pdf-mark)")].filter(
    (s) => s.childNodes.length === 1 && s.firstChild!.nodeType === Node.TEXT_NODE,
  );
  // All text of the page in one string; spans are separated by a space.
  const starts: number[] = [];
  let flat = "";
  for (const s of spans) {
    starts.push(flat.length);
    flat += (s.textContent ?? "") + " ";
  }
  const run = sentenceIn(fold(flat), terms);
  const rs: [number, number][] = run ? [[run.start, run.end]] : ranges(flat, words);

  const marks: HTMLElement[] = [];
  spans.forEach((span, i) => {
    const text = span.textContent ?? "";
    const from = starts[i];
    const own = rs
      .map(([a, b]) => [Math.max(a, from) - from, Math.min(b, from + text.length) - from])
      .filter(([a, b]) => a < b);
    if (own.length === 0) return;
    const parts: Node[] = [];
    let pos = 0;
    for (const [a, b] of own) {
      if (a > pos) parts.push(document.createTextNode(text.slice(pos, a)));
      const m = document.createElement("span");
      m.className = "pdf-mark highlight appended";
      m.textContent = text.slice(a, b);
      parts.push(m);
      marks.push(m);
      pos = b;
    }
    if (pos < text.length) parts.push(document.createTextNode(text.slice(pos)));
    span.replaceChildren(...parts);
  });
  return marks;
}

/** Removes the marks again, leaving the plain text spans. */
export function clearMarks(layer: HTMLElement) {
  const spans = new Set<HTMLElement>();
  for (const m of layer.querySelectorAll<HTMLElement>(".pdf-mark")) spans.add(m.parentElement!);
  for (const s of spans) s.replaceChildren(document.createTextNode(s.textContent ?? ""));
}
