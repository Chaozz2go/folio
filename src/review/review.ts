import type { ReviewPage } from "../api/types";

/** Front matter keys of a Prüfdatum (as the backend writes them). */
export const DUE = "pruefen_bis";
export const EVERY = "pruefen_alle";

/** The rhythms offered in the dialog, in months. */
export const RHYTHMS = [3, 6, 12, 24];

/** Tells every list of pages to check to load again. */
export const REVIEWS_CHANGED = "folio:reviews-changed";

/** "6 Monate" → 6; nothing sensible → 12 (as the backend reads it). */
export function monthsOf(s: string | undefined): number {
  const n = parseInt((s ?? "").trim(), 10);
  return n >= 1 && n <= 120 ? n : 12;
}

/** "alle 6 Monate", "jeden Monat", "jährlich", "alle 2 Jahre". */
export function rhythmText(months: number): string {
  if (months === 1) return "jeden Monat";
  if (months === 12) return "jährlich";
  if (months % 12 === 0) return `alle ${months / 12} Jahre`;
  return `alle ${months} Monate`;
}

/** Days from `today` to the date `YYYY-MM-DD` (negative: past), or null. */
export function daysUntil(ymd: string, today = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return null;
  const due = new Date(+m[1], +m[2] - 1, +m[3]);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((due.getTime() - start.getTime()) / 86_400_000);
}

/** Days before the date that a page counts as "bald fällig". */
export const SOON_DAYS = 14;

export type ReviewState = "late" | "soon" | "ok";

export function reviewState(due: string, today = new Date()): ReviewState {
  const days = daysUntil(due, today);
  if (days === null) return "ok";
  if (days <= 0) return "late";
  return days <= SOON_DAYS ? "soon" : "ok";
}

/** "seit 3 Tagen überfällig", "heute fällig", "in 5 Tagen fällig". */
export function dueText(due: string, today = new Date()): string {
  const days = daysUntil(due, today);
  if (days === null) return "";
  if (days === 0) return "heute fällig";
  if (days === 1) return "morgen fällig";
  if (days === -1) return "seit gestern fällig";
  if (days < 0) return `seit ${-days} Tagen fällig`;
  return `in ${days} Tagen fällig`;
}

/** Every page the user is to check (theirs, or nobody's), with its date, soonest first: a page shows up as soon as it gets a Prüfdatum. */
export function myReviews(pages: ReviewPage[]): ReviewPage[] {
  return pages.filter((p) => p.mine).sort((a, b) => a.due.localeCompare(b.due) || a.pageTitle.localeCompare(b.pageTitle));
}

/** What the user should check now: their pages (or nobody's) that are due or soon due, soonest first. */
export function toCheck(pages: ReviewPage[], today = new Date()): ReviewPage[] {
  return pages
    .filter((p) => p.mine && reviewState(p.due, today) !== "ok")
    .sort((a, b) => a.due.localeCompare(b.due) || a.pageTitle.localeCompare(b.pageTitle));
}
