/** A run of lines that is the same in both texts, only in the old one, or only in the new one. */
export interface DiffPart {
  kind: "same" | "removed" | "added";
  lines: string[];
}

/** Beyond this many line pairs the texts are compared as a whole (removed, then added). */
const MAX_CELLS = 4_000_000;

/** Line-by-line differences from `oldText` to `newText` (longest common subsequence). */
export function diffLines(oldText: string, newText: string): DiffPart[] {
  const a = oldText.replace(/\r\n/g, "\n").split("\n");
  const b = newText.replace(/\r\n/g, "\n").split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const out: DiffPart[] = [];
  const push = (kind: DiffPart["kind"], line: string) => {
    const last = out[out.length - 1];
    if (last?.kind === kind) last.lines.push(line);
    else out.push({ kind, lines: [line] });
  };
  for (let i = 0; i < start; i++) push("same", a[i]);
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const n = midA.length;
  const m = midB.length;
  if (n * m > MAX_CELLS) {
    midA.forEach((l) => push("removed", l));
    midB.forEach((l) => push("added", l));
  } else {
    // lcs[i][j]: length of the longest common subsequence of midA[i..] and midB[j..]
    const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        lcs[i][j] = midA[i] === midB[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && midA[i] === midB[j]) {
        push("same", midA[i]);
        i++;
        j++;
      } else if (j < m && (i === n || lcs[i][j + 1] >= lcs[i + 1][j])) {
        // removals first within a changed block reads more naturally
        if (i < n && lcs[i + 1][j] === lcs[i][j + 1]) {
          push("removed", midA[i]);
          i++;
        } else {
          push("added", midB[j]);
          j++;
        }
      } else {
        push("removed", midA[i]);
        i++;
      }
    }
  }
  for (let i = endA; i < a.length; i++) push("same", a[i]);
  return out;
}
