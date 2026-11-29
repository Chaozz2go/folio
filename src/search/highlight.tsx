import type { ReactNode } from "react";

/** Sorts, clamps to `[0, length]`, drops empty ranges and merges overlapping or adjacent ones. */
export function mergeRanges(ranges: [number, number][], length: number): [number, number][] {
  const sorted = ranges
    .map(([s, e]): [number, number] => [Math.max(0, s), Math.min(length, e)])
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [];
  for (const [s, e] of sorted) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  return merged;
}

/**
 * Wraps the given ranges of `snippet` in `<mark>`. Ranges are char offsets (Unicode code
 * points, as produced by Rust `chars`), so the text is split by code point, not UTF-16 unit.
 */
export function highlight(snippet: string, ranges: [number, number][]): ReactNode {
  const chars = Array.from(snippet);
  const parts: ReactNode[] = [];
  let pos = 0;
  for (const [s, e] of mergeRanges(ranges, chars.length)) {
    if (s > pos) parts.push(chars.slice(pos, s).join(""));
    parts.push(<mark key={s}>{chars.slice(s, e).join("")}</mark>);
    pos = e;
  }
  if (pos < chars.length) parts.push(chars.slice(pos).join(""));
  return <>{parts}</>;
}
