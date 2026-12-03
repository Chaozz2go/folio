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
