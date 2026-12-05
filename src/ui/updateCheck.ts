/** Whether a newer Folio is out: asks GitHub for the latest release. */

const LATEST = "https://api.github.com/repos/Chaozz2go/folio/releases/latest";
const RELEASES = "https://github.com/Chaozz2go/folio/releases/";

export interface Update {
  version: string;
  /** The release page to download it from. */
  url: string;
}

const parts = (v: string) => {
  const m = /^[vV]?(\d+)\.(\d+)\.(\d+)/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};

/** Whether version `a` is newer than `b` ("v0.21.0" > "0.20.0"); false if either is unreadable. */
export function isNewer(a: string, b: string): boolean {
  const x = parts(a);
  const y = parts(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

/** The latest release if it is newer than `current`; null otherwise or when GitHub can't be reached. */
export async function newerRelease(current: string, get: typeof fetch = fetch): Promise<Update | null> {
  try {
    const res = await get(LATEST, { headers: { Accept: "application/vnd.github+json" } });
    if (!res.ok) return null;
    const body = (await res.json()) as { tag_name?: unknown; html_url?: unknown };
    const tag = typeof body.tag_name === "string" ? body.tag_name : "";
    const url = typeof body.html_url === "string" ? body.html_url : "";
    // Only ever a link to this project's releases.
    if (!isNewer(tag, current) || !url.startsWith(RELEASES)) return null;
    return { version: tag.replace(/^[vV]/, ""), url };
  } catch {
    return null;
  }
}
