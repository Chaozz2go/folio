/** Something in a text that looks like a password or a key. */
export interface Secret {
  /** What it looks like, e.g. "Passwort". */
  kind: string;
  /** The finding with the secret part hidden ("Passwort: Ge••••"). */
  masked: string;
}

const mask = (s: string) => (s.length <= 2 ? "••••" : `${s.slice(0, 2)}${"•".repeat(Math.min(8, s.length - 2))}`);

const RULES: { kind: string; re: RegExp; secret: (m: RegExpExecArray) => string; label: (m: RegExpExecArray) => string }[] = [
  {
    kind: "Passwort",
    // "Passwort: x", "Kennwort = x", "password: x", "pwd: x" (not "Passwort ändern" or an empty value)
    re: /\b(passw(?:or)?t|password|passwd|kennwort|pwd|pw|pin)\s*[:=]\s*(\S{3,})/gi,
    secret: (m) => m[2],
    label: (m) => m[1],
  },
  { kind: "Privater Schlüssel", re: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/g, secret: () => "", label: () => "PRIVATE KEY" },
  { kind: "AWS-Zugangsschlüssel", re: /\b(AKIA[0-9A-Z]{16})\b/g, secret: (m) => m[1], label: () => "AWS" },
  { kind: "GitHub-Token", re: /\b(gh[pousr]_[A-Za-z0-9]{30,})\b/g, secret: (m) => m[1], label: () => "GitHub" },
  { kind: "API-Schlüssel", re: /\b(sk-[A-Za-z0-9_-]{20,})\b/g, secret: (m) => m[1], label: () => "Schlüssel" },
  {
    kind: "Schlüssel",
    re: /\b(api[_-]?key|secret|token|client[_-]?secret)\s*[:=]\s*["']?([A-Za-z0-9_\-+/=.]{12,})/gi,
    secret: (m) => m[2],
    label: (m) => m[1],
  },
];

/** Passwords and keys in `text` (each finding once). */
export function findSecrets(text: string): Secret[] {
  const out: Secret[] = [];
  const seen = new Set<string>();
  for (const rule of RULES) {
    for (const m of text.matchAll(rule.re)) {
      // Punctuation after the value belongs to the sentence.
      const value = rule.secret(m as RegExpExecArray).replace(/[.,;:!?)]+$/, "");
      // A placeholder is no secret.
      if (/^(\*+|•+|x+|\.{3,}|<[^>]*>|\[[^\]]*\]|siehe|im|keins?|unbekannt|\?+)$/i.test(value)) continue;
      const key = `${rule.kind}:${value}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const label = rule.label(m as RegExpExecArray);
      out.push({ kind: rule.kind, masked: value ? `${label}: ${mask(value)}` : label });
    }
  }
  return out;
}
