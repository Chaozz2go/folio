/** On/off settings kept in the browser storage of the app window. */
export function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function writeFlag(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? "1" : "0");
  } catch {
    // only a convenience
  }
}

const SPELL_KEY = "folio.spellcheck";
const SPELL_EVENT = "folio:spellcheck";

/** Red wavy lines under typos while editing (on unless switched off). */
export function spellcheckOn(): boolean {
  try {
    return localStorage.getItem(SPELL_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setSpellcheck(on: boolean) {
  writeFlag(SPELL_KEY, on);
  window.dispatchEvent(new CustomEvent(SPELL_EVENT));
}

/** Calls `fn` whenever the spellcheck setting changes; returns the unsubscribe. */
export function onSpellcheckChange(fn: () => void): () => void {
  window.addEventListener(SPELL_EVENT, fn);
  return () => window.removeEventListener(SPELL_EVENT, fn);
}

const UPDATE_KEY = "folio.updateCheck";
const UPDATE_EVENT = "folio:updatecheck";

/** Whether Folio asks GitHub for newer versions (off unless switched on). */
export function updateCheckOn(): boolean {
  return readFlag(UPDATE_KEY);
}

export function setUpdateCheck(on: boolean) {
  writeFlag(UPDATE_KEY, on);
  window.dispatchEvent(new CustomEvent(UPDATE_EVENT));
}

/** Calls `fn` whenever the update check is switched; returns the unsubscribe. */
export function onUpdateCheckChange(fn: () => void): () => void {
  window.addEventListener(UPDATE_EVENT, fn);
  return () => window.removeEventListener(UPDATE_EVENT, fn);
}

const NOTIFY_KEY = "folio.systemNotifications";

/** Windows notifications for due tasks and new mentions (on unless switched off). */
export function systemNotificationsOn(): boolean {
  try {
    return localStorage.getItem(NOTIFY_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setSystemNotifications(on: boolean) {
  writeFlag(NOTIFY_KEY, on);
}

const GLOBAL_NOTE_KEY = "folio.globalNote";

/** Ctrl+Alt+N for a quick note in all programs, not only in Folio (on unless switched off). */
export function globalNoteOn(): boolean {
  try {
    return localStorage.getItem(GLOBAL_NOTE_KEY) !== "0";
  } catch {
    return true;
  }
}

/** Takes effect at the next start of Folio. */
export function setGlobalNote(on: boolean) {
  writeFlag(GLOBAL_NOTE_KEY, on);
}

const NAV_HIDDEN_KEY = "folio.navHidden";
const NAV_EVENT = "folio:nav";

/** The entries of the navigation one can switch off (Bücherregal and Einstellungen always stay). */
export const NAV_CHOICES = [
  { id: "home", label: "Startseite" },
  { id: "tasks", label: "Meine Aufgaben" },
  { id: "incidents", label: "Incidents" },
  { id: "akten", label: "Akten" },
  { id: "logbuch", label: "Logbuch" },
  { id: "hefte", label: "Hefte" },
  { id: "team", label: "Team-Übersicht" },
  { id: "favorites", label: "Favoriten" },
  { id: "templates", label: "Vorlagen" },
  { id: "papierkorb", label: "Papierkorb" },
] as const;
export type NavChoice = (typeof NAV_CHOICES)[number]["id"];

/** The navigation entries switched off (per person and computer). */
export function navHidden(): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(NAV_HIDDEN_KEY) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export function setNavShown(id: NavChoice, on: boolean) {
  const hidden = navHidden();
  if (on) hidden.delete(id);
  else hidden.add(id);
  try {
    localStorage.setItem(NAV_HIDDEN_KEY, JSON.stringify(NAV_CHOICES.map((c) => c.id).filter((c) => hidden.has(c))));
  } catch {
    // only a convenience
  }
  window.dispatchEvent(new CustomEvent(NAV_EVENT));
}

/** Calls `fn` whenever the navigation entries are switched; returns the unsubscribe. */
export function onNavChange(fn: () => void): () => void {
  window.addEventListener(NAV_EVENT, fn);
  return () => window.removeEventListener(NAV_EVENT, fn);
}

/** Where Folio starts: the Startseite, unless it is switched off. */
export function startSection(): "home" | "shelf" {
  return navHidden().has("home") ? "shelf" : "home";
}
