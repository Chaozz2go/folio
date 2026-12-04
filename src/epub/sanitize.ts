const HANDLER = /(<[a-z][^>]*?)\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi;

/**
 * Takes what could run out of an e-book's chapter: <script> elements, on… event handlers and
 * javascript: links. The app's CSP blocks them anyway; this is the second lock.
 */
export function withoutScripts(html: string): string {
  let out = html.replace(/<script\b[\s\S]*?<\/script\s*>/gi, "").replace(/<script\b[^>]*\/>/gi, "");
  // A tag can carry several handlers: until none is left.
  for (let before = ""; before !== out; ) {
    before = out;
    out = out.replace(HANDLER, (_m, start: string) => start);
  }
  return out.replace(/(\s(?:href|src|xlink:href)\s*=\s*["']?)\s*javascript:[^"'\s>]*/gi, "$1#");
}
