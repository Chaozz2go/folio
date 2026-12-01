const day = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

const date = (ms: number) =>
  new Date(ms).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

/** "Heute", "Gestern", "vor 3 Tagen" or the date. */
export function relativeDay(ms: number, now = Date.now()): string {
  const days = Math.round((day(now) - day(ms)) / 86_400_000);
  if (days <= 0) return "Heute";
  if (days === 1) return "Gestern";
  if (days < 7) return `vor ${days} Tagen`;
  return date(ms);
}

/** "Heute, 14:27", "Gestern, 09:10" or "28.11.2026, 18:02". */
export function dayAndTime(ms: number, now = Date.now()): string {
  const time = new Date(ms).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  const days = Math.round((day(now) - day(ms)) / 86_400_000);
  if (days === 0) return `Heute, ${time}`;
  if (days === 1) return `Gestern, ${time}`;
  return `${date(ms)}, ${time}`;
}

/** "gerade eben", "vor 12 Min.", "vor 3 Std." or like `relativeDay`. */
export function relativeTime(ms: number, now = Date.now()): string {
  const min = Math.floor((now - ms) / 60_000);
  if (min < 1) return "gerade eben";
  if (min < 60) return `vor ${min} Min.`;
  if (min < 12 * 60) return `vor ${Math.floor(min / 60)} Std.`;
  return relativeDay(ms, now);
}
