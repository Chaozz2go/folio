/** Multiplies each RGB channel of a `#rrggbb` color by (1 - amount). */
export function darken(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const f = 1 - amount;
  const ch = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * f)))
      .toString(16)
      .padStart(2, "0");
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

function rgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** True for pale colors that need dark text on top (perceived brightness). */
export function isLight(hex: string): boolean {
  const c = rgb(hex);
  if (!c) return false;
  return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255 > 0.62;
}

/** Hue in degrees (0–360) and saturation (0–1) of a `#rrggbb` color. */
export function hueSat(hex: string): { hue: number; sat: number; chroma: number } {
  const c = rgb(hex);
  if (!c) return { hue: 0, sat: 0, chroma: 0 };
  const [r, g, b] = c.map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return { hue: 0, sat: 0, chroma: 0 };
  const sat = d / (1 - Math.abs(max + min - 1));
  let hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hue *= 60;
  return { hue: hue < 0 ? hue + 360 : hue, sat, chroma: d };
}

/** Lightens a `#rrggbb` color towards white by `amount` (0–1). */
export function lighten(hex: string, amount: number): string {
  const c = rgb(hex);
  if (!c) return hex;
  const ch = (v: number) =>
    Math.round(v + (255 - v) * amount)
      .toString(16)
      .padStart(2, "0");
  return `#${ch(c[0])}${ch(c[1])}${ch(c[2])}`;
}
