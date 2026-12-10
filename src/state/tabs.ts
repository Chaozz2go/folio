/** A tab: a book (and a page in it) kept open next to others. */
export interface Tab {
  key: string;
  bookId: string;
  pageId: string | null;
  /** Page title, or the book's while no page is open ("" until known). */
  title: string;
  /** Colour of the book, for the dot in front of the title. */
  color: string | null;
  /** Book title, for the tooltip "Buch › Seite". */
  book?: string;
}

export interface Tabs {
  tabs: Tab[];
  /** The tab in front (left, when two are side by side). */
  active: string | null;
  /** The tab shown beside the active one (right), if any. */
  split: string | null;
}

export const NO_TABS: Tabs = { tabs: [], active: null, split: null };

let counter = 0;
const newKey = () => `tab-${Date.now().toString(36)}-${++counter}`;

/**
 * Opens a book (page) — in the active tab, or with `newTab` in a new one right after it.
 * Without any tab yet, the first one is made.
 */
export function openIn(t: Tabs, bookId: string, pageId: string | null, newTab: boolean, key = newKey): Tabs {
  const current = t.tabs.find((x) => x.key === t.active);
  if (current && !newTab) {
    if (current.bookId === bookId && current.pageId === pageId) return t;
    const sameBook = current.bookId === bookId;
    return {
      ...t,
      tabs: t.tabs.map((x) =>
        x.key === current.key ? { ...x, bookId, pageId, ...(sameBook ? {} : { title: "", color: null, book: undefined }) } : x,
      ),
    };
  }
  const tab: Tab = { key: key(), bookId, pageId, title: "", color: null };
  const at = current ? t.tabs.indexOf(current) + 1 : t.tabs.length;
  // Side by side, the half it was opened from stays beside it (an incident next to its runbook).
  const split = t.split && current ? current.key : t.split;
  return { tabs: [...t.tabs.slice(0, at), tab, ...t.tabs.slice(at)], active: tab.key, split };
}

/**
 * Opens a book (page) in a new tab right after the one in front and shows it beside that one.
 * A pair already side by side keeps its tabs; the new one takes the other half's place.
 * Without a tab in front, it simply becomes the first.
 */
export function openBeside(t: Tabs, bookId: string, pageId: string | null, key = newKey): Tabs {
  if (!t.tabs.some((x) => x.key === t.active)) return openIn(t, bookId, pageId, true, key);
  const opened = openIn({ ...t, split: null }, bookId, pageId, true, key);
  return { ...opened, active: t.active, split: opened.active };
}

/**
 * Opens a book (page) in the tab `key` without bringing it to the front (a half that navigates
 * on its own). Nothing happens when that tab is closed meanwhile.
 */
export function openInTab(t: Tabs, key: string, bookId: string, pageId: string | null): Tabs {
  if (!t.tabs.some((x) => x.key === key)) return t;
  const swapped = focus(t, key);
  const opened = openIn(swapped, bookId, pageId, false);
  return { ...opened, active: t.active, split: t.split };
}

const below = (id: string, bookId: string) => id === bookId || id.startsWith(`${bookId}/`);

/** A book moved or was renamed: its tabs (and their pages) follow. */
export function forwardBook(t: Tabs, oldId: string, newId: string): Tabs {
  if (oldId === newId || !t.tabs.some((x) => x.bookId === oldId)) return t;
  return {
    ...t,
    tabs: t.tabs.map((x) =>
      x.bookId === oldId
        ? { ...x, bookId: newId, pageId: x.pageId && below(x.pageId, oldId) ? newId + x.pageId.slice(oldId.length) : x.pageId }
        : x,
    ),
  };
}

/** A book is gone (deleted, moved to the other area): its tabs close. */
export function dropBook(t: Tabs, bookId: string): Tabs {
  return t.tabs.filter((x) => x.bookId === bookId).reduce((acc, x) => closeTab(acc, x.key), t);
}

/** Closes a tab; the active one hands over to its right (else left) neighbour. */
export function closeTab(t: Tabs, key: string): Tabs {
  const i = t.tabs.findIndex((x) => x.key === key);
  if (i < 0) return t;
  const tabs = t.tabs.filter((x) => x.key !== key);
  if (tabs.length === 0) return NO_TABS;
  let active = t.active;
  let split = t.split === key ? null : t.split;
  if (key === t.active) {
    // Side by side: the other half comes to the front alone.
    if (split) {
      active = split;
      split = null;
    } else active = (tabs[i] ?? tabs[i - 1]).key;
  }
  return { tabs, active, split };
}

/** Sets what a tab shows as its name (no change when the tab is gone or the name is the same). */
export function retitle(t: Tabs, key: string, title: string, color: string | null, book?: string): Tabs {
  const tab = t.tabs.find((x) => x.key === key);
  if (!tab || (tab.title === title && tab.color === color && tab.book === book)) return t;
  return { ...t, tabs: t.tabs.map((x) => (x.key === key ? { ...x, title, color, book } : x)) };
}

/**
 * Brings a tab to the front. Side by side, the other half swaps places with the one in front;
 * a tab outside the pair takes the front half's place.
 */
export function focus(t: Tabs, key: string): Tabs {
  if (key === t.active || !t.tabs.some((x) => x.key === key)) return t;
  if (key === t.split) return { ...t, active: key, split: t.active };
  return { ...t, active: key };
}
